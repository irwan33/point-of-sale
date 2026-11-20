import { createHash, randomBytes } from 'node:crypto';

import { z } from 'zod';

import { badRequest, conflict } from '../../lib/errors';
import { success } from '../../lib/http';
import { hashPin } from '../../lib/password';
import { prismaAdmin } from '../../lib/prisma';
import { assertTenantSlug, normalizeTenantSlug, provisionTenant } from '../../lib/tenant-provisioning';
import type { AppInstance } from '../../types';

const registerSchema = z.object({
  draftToken: z.string().trim().min(20).max(200),
  name: z.string().trim().min(2).max(120),
  slug: z.string().trim().min(3).max(63),
  consent: z.literal(true),
  consentVersion: z.string().trim().min(1).max(40),
  captchaToken: z.string().trim().min(5).max(200),
  pin: z.string().regex(/^\d{4}$/),
});

export async function googleRegisterRoutes(app: AppInstance): Promise<void> {
  app.post(
    '/public/register/google',
    { schema: { tags: ['Public'], summary: 'Daftar tenant dengan Google' }, bodyLimit: 16 * 1024 },
    async (request) => {
      const parsed = registerSchema.safeParse(request.body);
      if (!parsed.success) throw badRequest('Data pendaftaran tidak valid.');
      const body = parsed.data;
      const slug = normalizeTenantSlug(body.slug);
      try {
        assertTenantSlug(slug);
      } catch {
        throw badRequest('Slug tenant tidak valid.');
      }
      const tokenHash = createHash('sha256').update(body.draftToken).digest('hex');
      const draft = await prismaAdmin.registrationDraft.findUnique({ where: { tokenHash } });
      if (!draft || draft.expiresAt <= new Date()) throw badRequest('Sesi pendaftaran kedaluwarsa.');
      const identityId = (draft.data as { identityId?: string } | null)?.identityId;
      if (!identityId) throw badRequest('Identitas pendaftaran tidak ditemukan.');
      const existing = await prismaAdmin.tenant.findUnique({ where: { slug } });
      if (existing) throw conflict('Slug tenant sudah digunakan.');
      let handoffCode = '';
      try {
        const result = await prismaAdmin.$transaction(async (tx) => {
          const tenant = await tx.tenant.create({
            data: {
              name: body.name,
              slug,
              ownerName: draft.email,
              status: 'TRIAL',
              trialEndsAt: new Date(Date.now() + 14 * 86_400_000),
            },
          });
          const provisioning = await provisionTenant(tx, {
            tenantId: tenant.id,
            tenantName: body.name,
            slug,
            ownerName: draft.email,
          });
          await tx.staff.update({
            where: { id: provisioning.ownerId },
            data: {
              pinHash: await hashPin(body.pin),
              pinUpdatedAt: new Date(),
              mustChangePin: false,
              setupTokenHash: null,
              setupTokenExpiresAt: null,
            },
          });
          await tx.staffGoogleIdentity.create({
            data: { tenantId: tenant.id, staffId: provisioning.ownerId, identityId },
          });
          await tx.consentRecord.create({
            data: { tenantId: tenant.id, identityId, consentVersion: body.consentVersion },
          });
          await tx.registrationDraft.delete({ where: { id: draft.id } });
          return { tenant, ownerId: provisioning.ownerId };
        });
        handoffCode = randomBytes(32).toString('base64url');
        await prismaAdmin.handoffCode.create({
          data: {
            codeHash: createHash('sha256').update(handoffCode).digest('hex'),
            identityId,
            staffId: result.ownerId,
            tenantId: result.tenant.id,
            tenantSlug: slug,
            expiresAt: new Date(Date.now() + 60_000),
          },
        });
      } catch (error) {
        if (error instanceof Error && error.message.includes('Unique constraint')) {
          throw conflict('Slug tenant sudah digunakan.');
        }
        throw error;
      }
      await prismaAdmin.authEvent.create({
        data: { eventType: 'GOOGLE_REGISTRATION', outcome: 'SUCCESS', tenantSlug: slug, identityId },
      });
      return success({
        status: 'HANDOFF',
        tenantSlug: slug,
        code: handoffCode,
        trialEndsAt: new Date(Date.now() + 14 * 86_400_000).toISOString(),
      });
    },
  );
}
