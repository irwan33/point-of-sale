import { createHash, randomBytes } from 'node:crypto';

import { z } from 'zod';

import { getEnv } from '../../env';
import { badRequest, conflict, forbidden, notFound } from '../../lib/errors';
import { success } from '../../lib/http';
import { Prisma, prismaAdmin } from '../../lib/prisma';
import { countDashboardLoginMethods, revokeStaffSessions } from '../../lib/staff-sessions';
import type { AppInstance, JwtPayload } from '../../types';

export const INVITATION_TTL_MS = 72 * 60 * 60_000;

const paramsSchema = z.object({ id: z.string().uuid() });
const invitationSchema = z.object({ email: z.string().trim().toLowerCase().email().max(200) }).strict();

export function hashInvitationToken(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}

export async function writeStaffAudit(
  client: Prisma.TransactionClient | typeof prismaAdmin,
  input: {
    tenantId: string;
    staffId: string;
    actor: { id: string | null; name: string };
    action: string;
    metadata?: Prisma.InputJsonValue;
  },
): Promise<void> {
  const staff = await client.staff.findUnique({ where: { id: input.staffId }, select: { storeId: true } });
  if (!staff) return;
  await client.auditLog.create({
    data: {
      tenantId: input.tenantId,
      storeId: staff.storeId,
      actorStaffId: input.actor.id,
      actorName: input.actor.name,
      action: input.action,
      entityType: 'STAFF',
      entityId: input.staffId,
      metadata: input.metadata,
    },
  });
}

/** OWNER boleh mengelola semua staf dashboard; MANAGER hanya MANAGER atau dirinya sendiri. */
async function loadManagedStaff(user: JwtPayload, staffId: string) {
  if (user.role !== 'OWNER' && user.role !== 'MANAGER') throw forbidden();
  const target = await prismaAdmin.staff.findFirst({
    where: { id: staffId, tenantId: user.tenantId },
    include: { tenant: { select: { name: true, slug: true } } },
  });
  if (!target) throw notFound('Staf tidak ditemukan.');
  if (user.role === 'MANAGER' && target.role === 'OWNER') throw forbidden();
  return target;
}

export async function googleInvitationRoutes(app: AppInstance): Promise<void> {
  app.post(
    '/staff/:id/google-invitations',
    { preHandler: [app.authenticate], bodyLimit: 16 * 1024 },
    async (request, reply) => {
      reply.header('cache-control', 'no-store');
      const params = paramsSchema.safeParse(request.params);
      const body = invitationSchema.safeParse(request.body);
      if (!params.success || !body.success) throw badRequest('Data undangan tidak valid.');
      const user = request.user;
      const target = await loadManagedStaff(user, params.data.id);
      if (!target.isActive || (target.role !== 'OWNER' && target.role !== 'MANAGER')) {
        throw badRequest('Undangan Google hanya untuk OWNER atau MANAGER aktif.');
      }
      const email = body.data.email;
      if (target.email && target.email !== email) {
        throw conflict('Email undangan berbeda dengan email staf.');
      }
      if (await prismaAdmin.staffGoogleIdentity.count({ where: { staffId: target.id } })) {
        throw conflict('Staf sudah tertaut ke akun Google.');
      }

      const token = randomBytes(32).toString('base64url');
      const now = new Date();
      const expiresAt = new Date(now.getTime() + INVITATION_TTL_MS);
      try {
        await prismaAdmin.$transaction(async (tx) => {
          if (!target.email) {
            await tx.staff.update({ where: { id: target.id }, data: { email } });
          }
          const revoked = await tx.staffInvitation.updateMany({
            where: { staffId: target.id, usedAt: null, revokedAt: null },
            data: { revokedAt: now },
          });
          await tx.staffInvitation.create({
            data: {
              tenantId: target.tenantId,
              staffId: target.id,
              email,
              role: target.role,
              tokenHash: hashInvitationToken(token),
              createdByStaffId: user.sub,
              expiresAt,
              createdAt: now,
            },
          });
          await writeStaffAudit(tx, {
            tenantId: target.tenantId,
            staffId: target.id,
            actor: { id: user.sub, name: user.name },
            action: 'GOOGLE_INVITATION_CREATED',
            metadata: { revokedPrevious: revoked.count },
          });
        });
      } catch (error) {
        if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
          throw conflict('Email sudah dipakai staf lain di tenant ini.');
        }
        throw error;
      }

      const url = new URL('/api/v1/auth/google/start', getEnv().AUTH_CENTRAL_URL);
      url.searchParams.set('mode', 'INVITE');
      url.searchParams.set('invitation', token);
      return success({
        url: url.toString(),
        expiresAt: expiresAt.toISOString(),
        staffName: target.name,
        tenantName: target.tenant.name,
      });
    },
  );

  app.delete(
    '/staff/:id/google-identity',
    { preHandler: [app.authenticate] },
    async (request) => {
      const params = paramsSchema.safeParse(request.params);
      if (!params.success) throw badRequest('Data tidak valid.');
      const user = request.user;
      const target = await loadManagedStaff(user, params.data.id);
      await prismaAdmin.$transaction(async (tx) => {
        const link = await tx.staffGoogleIdentity.findFirst({
          where: { staffId: target.id, tenantId: target.tenantId },
        });
        if (!link) throw notFound('Staf belum tertaut ke akun Google.');
        if ((await countDashboardLoginMethods(tx, target.id, { excludeGoogle: true })) === 0) {
          throw conflict('Tidak dapat melepas metode login dashboard terakhir.');
        }
        await tx.staffGoogleIdentity.delete({ where: { id: link.id } });
        await revokeStaffSessions(tx, target.id);
        await tx.authEvent.create({
          data: {
            eventType: 'GOOGLE_UNLINK',
            outcome: 'SUCCESS',
            identityId: link.identityId,
            staffId: target.id,
            tenantSlug: target.tenant.slug,
          },
        });
        await writeStaffAudit(tx, {
          tenantId: target.tenantId,
          staffId: target.id,
          actor: { id: user.sub, name: user.name },
          action: 'GOOGLE_UNLINKED',
        });
      });
      return success({ unlinked: true });
    },
  );
}
