import { createHash, randomBytes } from 'node:crypto';

import { pinSchema } from '@pos/shared';
import { z } from 'zod';

import { getEnv } from '../../env';
import {
  hasForeignOrigin,
  readTenantPicker,
  redirectToAuthError,
  serializeCentralCookie,
  signTenantPicker,
  TENANT_PICKER_COOKIE,
  TENANT_PICKER_TTL_SECONDS,
} from '../../lib/browser-auth';
import { badRequest, forbidden, rateLimited, unauthorized } from '../../lib/errors';
import { success } from '../../lib/http';
import { verifyPinWithLockout } from '../../lib/pin-lockout';
import { prismaAdmin } from '../../lib/prisma';
import { cookiesAreSecure } from '../../lib/session-cookies';
import { getTenantContext } from '../../lib/tenant-context';
import { buildTenantHandoffUrl } from '../../lib/tenant-url';
import type { AppInstance } from '../../types';
import { addTenantDraftCookie } from './register';

export type DashboardRole = 'OWNER' | 'MANAGER';
export type EligibleTenant = {
  slug: string;
  name: string;
  tenantId: string;
  staffId: string;
  role: DashboardRole;
};
export type TenantMembership = {
  slug: string;
  name: string;
  tenantId: string;
  logoUrl: string | null;
  outlets: number;
  roles: Array<{ staffId: string; role: DashboardRole }>;
};

const HANDOFF_TTL_MS = 60_000;

/** Keanggotaan dashboard milik identitas akun: staf aktif OWNER/MANAGER tertaut di tenant yang tidak SUSPENDED/TERMINATED. */
export async function loadTenantMemberships(identityId: string): Promise<TenantMembership[]> {
  const links = await prismaAdmin.staffIdentity.findMany({
    where: { identityId },
    select: { staffId: true, tenantId: true },
  });
  if (links.length === 0) return [];
  const staff = await prismaAdmin.staff.findMany({
    where: { id: { in: links.map((link) => link.staffId) }, isActive: true },
    include: {
      tenant: {
        select: {
          slug: true,
          name: true,
          status: true,
          stores: {
            where: { isActive: true },
            select: { logoUrl: true },
            orderBy: { createdAt: 'asc' },
          },
        },
      },
    },
    orderBy: { createdAt: 'asc' },
  });
  const tenants = new Map<string, TenantMembership>();
  for (const member of staff) {
    if (!links.some((link) => link.staffId === member.id && link.tenantId === member.tenantId))
      continue;
    if (member.role !== 'OWNER' && member.role !== 'MANAGER') continue;
    if (member.tenant.status === 'SUSPENDED' || member.tenant.status === 'TERMINATED') continue;
    const existing = tenants.get(member.tenant.slug);
    if (existing) {
      existing.roles.push({ staffId: member.id, role: member.role });
      continue;
    }
    tenants.set(member.tenant.slug, {
      slug: member.tenant.slug,
      name: member.tenant.name,
      tenantId: member.tenantId,
      logoUrl: member.tenant.stores.find((store) => store.logoUrl)?.logoUrl ?? null,
      outlets: member.tenant.stores.length,
      roles: [{ staffId: member.id, role: member.role }],
    });
  }
  return [...tenants.values()];
}

/** Usaha milik pemilik yang sedang masuk: usaha saat ini ditambah usaha lain tempat akun yang sama (tautan identitas) menjadi OWNER aktif. */
export async function loadOwnedTenantIds(user: {
  sub: string;
  tenantId: string;
  role: string;
}): Promise<string[]> {
  if (user.role !== 'OWNER') return [user.tenantId];
  const link = await prismaAdmin.staffIdentity.findFirst({
    where: { staffId: user.sub, tenantId: user.tenantId },
    select: { identityId: true },
  });
  const owned = link ? await loadTenantMemberships(link.identityId) : [];
  return [
    ...new Set([
      user.tenantId,
      ...owned
        .filter((item) => item.roles.some((entry) => entry.role === 'OWNER'))
        .map((item) => item.tenantId),
    ]),
  ];
}

/** Satu entri per tenant (peran pertama) untuk pemeriksaan kelayakan di callback. */
export async function loadEligibleTenants(identityId: string): Promise<EligibleTenant[]> {
  return (await loadTenantMemberships(identityId)).map(({ slug, name, tenantId, roles }) => ({
    slug,
    name,
    tenantId,
    staffId: roles[0]!.staffId,
    role: roles[0]!.role,
  }));
}

const selectSchema = z
  .object({
    tenant: z.string().trim().min(1).max(63),
    staffId: z.string().uuid(),
    pin: pinSchema,
  })
  .strict();
// `next=tambah`: dari tombol Tambah usaha di Pengaturan, langsung ke langkah data usaha baru.
const resumeSchema = z.object({
  code: z.string().trim().min(20).max(128),
  next: z.literal('tambah').optional(),
});

function hashCode(code: string): string {
  return createHash('sha256').update(code).digest('hex');
}

export async function tenantPickerRoutes(app: AppInstance): Promise<void> {
  app.get(
    '/auth/tenants',
    { schema: { tags: ['Auth'], summary: 'Daftar usaha dan peran pemilih' } },
    async (request, reply) => {
      reply.header('cache-control', 'no-store');
      const identityId = await readTenantPicker(request, getEnv().JWT_SECRET);
      if (!identityId) throw unauthorized('Sesi pemilih usaha kedaluwarsa.');
      const [identity, tenants] = await Promise.all([
        prismaAdmin.accountIdentity.findUnique({
          where: { id: identityId },
          select: { email: true },
        }),
        loadTenantMemberships(identityId),
      ]);
      return success({
        email: identity?.email ?? null,
        tenants: tenants.map(({ slug, name, logoUrl, outlets, roles }) => ({
          slug,
          name,
          logoUrl,
          outlets,
          roles,
        })),
      });
    },
  );

  // Langkah terakhir login pemilik/manajer: usaha + peran (staf) + PIN staf itu, lalu handoff ke subdomain tenant.
  app.post(
    '/auth/select-tenant',
    {
      schema: { tags: ['Auth'], summary: 'Pilih usaha dan peran, verifikasi PIN, lalu handoff' },
      bodyLimit: 1024,
      config: { rateLimit: { max: getEnv().AUTH_RATE_LIMIT_MAX, timeWindow: '1 minute' } },
    },
    async (request, reply) => {
      reply.header('cache-control', 'no-store');
      const env = getEnv();
      const fail = async (reason: string, identityId: string | null, staffId?: string) => {
        await prismaAdmin.authEvent.create({
          data: {
            eventType: 'TENANT_SELECT',
            outcome: 'FAILURE',
            identityId,
            staffId,
            metadata: { reason },
          },
        });
      };
      if (hasForeignOrigin(request, env.AUTH_CENTRAL_URL)) {
        await fail('ORIGIN_INVALID', null);
        throw forbidden();
      }
      const identityId = await readTenantPicker(request, env.JWT_SECRET);
      if (!identityId) {
        await fail('PICKER_SESSION_INVALID', null);
        throw unauthorized('Sesi pemilih usaha kedaluwarsa. Masuk lagi.');
      }
      const parsed = selectSchema.safeParse(request.body);
      if (!parsed.success) throw badRequest('PIN harus 4 digit angka.', { field: 'pin' });
      const membership = (await loadTenantMemberships(identityId)).find(
        (tenant) => tenant.slug === parsed.data.tenant,
      );
      const role = membership?.roles.find((item) => item.staffId === parsed.data.staffId);
      if (!membership || !role) {
        await fail('TENANT_SELECTION_INVALID', identityId);
        throw forbidden('Anda tidak memiliki akses ke usaha atau peran ini.');
      }

      const staff = await prismaAdmin.staff.findUniqueOrThrow({ where: { id: role.staffId } });
      const pinCheck = await verifyPinWithLockout({
        client: prismaAdmin,
        staff,
        pin: parsed.data.pin,
        ip: request.ip,
        source: 'PICKER_PIN',
      });
      if (!pinCheck.valid) {
        await fail(
          pinCheck.ipLimited ? 'PIN_IP_LIMITED' : pinCheck.locked ? 'PIN_LOCKED' : 'PIN_INVALID',
          identityId,
          staff.id,
        );
        if (pinCheck.ipLimited) throw rateLimited('Terlalu banyak percobaan PIN dari alamat ini.');
        if (pinCheck.locked)
          throw unauthorized('Akun terkunci sementara karena percobaan PIN gagal.');
        throw unauthorized('PIN salah. Coba lagi.');
      }

      const code = randomBytes(32).toString('base64url');
      const issuedAt = new Date();
      await prismaAdmin.handoffCode.create({
        data: {
          codeHash: hashCode(code),
          identityId,
          staffId: staff.id,
          tenantId: membership.tenantId,
          tenantSlug: membership.slug,
          createdAt: issuedAt,
          expiresAt: new Date(issuedAt.getTime() + HANDOFF_TTL_MS),
        },
      });
      await prismaAdmin.authEvent.create({
        data: {
          eventType: 'TENANT_SELECT',
          outcome: 'SUCCESS',
          identityId,
          staffId: staff.id,
          tenantSlug: membership.slug,
        },
      });
      const handoffUrl = buildTenantHandoffUrl({
        slug: membership.slug,
        baseDomain: env.domain.baseDomain,
        centralUrl: env.AUTH_CENTRAL_URL,
        code,
      });
      reply.header('referrer-policy', 'no-referrer');
      reply.header(
        'set-cookie',
        serializeCentralCookie(TENANT_PICKER_COOKIE, '', 0, cookiesAreSecure()),
      );
      return success({ redirectUrl: handoffUrl.toString() });
    },
  );

  // Ganti usaha dari dashboard: sesi tenant + tautan akun -> kode sekali pakai -> pemilih usaha di domain pusat.
  app.post('/auth/switch', { preHandler: [app.authenticate] }, async (request, reply) => {
    reply.header('cache-control', 'no-store');
    const env = getEnv();
    const tenant = getTenantContext();
    const { sub, tenantId } = request.user;
    if (!tenant?.tenantSlug || tenant.tenantId !== tenantId)
      throw badRequest('Ganti usaha harus dari subdomain tenant.');
    const link = await prismaAdmin.staffIdentity.findFirst({
      where: { staffId: sub, tenantId },
      select: { identityId: true },
    });
    if (!link) throw forbidden('Buat akun login di Pengaturan > Akun saya untuk berganti usaha.');
    const code = randomBytes(32).toString('base64url');
    const issuedAt = new Date();
    await prismaAdmin.handoffCode.create({
      data: {
        codeHash: hashCode(code),
        identityId: link.identityId,
        staffId: sub,
        tenantId,
        tenantSlug: tenant.tenantSlug,
        purpose: 'TENANT_SWITCH',
        createdAt: issuedAt,
        expiresAt: new Date(issuedAt.getTime() + HANDOFF_TTL_MS),
      },
    });
    const url = new URL('/api/v1/auth/resume', env.AUTH_CENTRAL_URL);
    url.searchParams.set('code', code);
    return success({ redirectUrl: url.toString() });
  });

  app.get(
    '/auth/resume',
    { schema: { tags: ['Auth'], summary: 'Buka pemilih usaha dari kode ganti usaha' } },
    async (request, reply) => {
      reply.header('cache-control', 'no-store');
      reply.header('referrer-policy', 'no-referrer');
      const env = getEnv();
      const reject = async (reason: string) => {
        await prismaAdmin.authEvent.create({
          data: { eventType: 'TENANT_SWITCH', outcome: 'FAILURE', metadata: { reason } },
        });
        return redirectToAuthError(reply, reason);
      };
      if (getTenantContext()?.tenantSlug) return reject('TENANT_SELECTION_INVALID');
      const parsed = resumeSchema.safeParse(request.query);
      if (!parsed.success) return reject('CODE_INVALID');
      const now = new Date();
      const codeHash = hashCode(parsed.data.code);
      const claimed = await prismaAdmin.handoffCode.updateMany({
        where: { codeHash, purpose: 'TENANT_SWITCH', usedAt: null, expiresAt: { gt: now } },
        data: { usedAt: now },
      });
      if (claimed.count !== 1) return reject('CODE_INVALID');
      const handoff = await prismaAdmin.handoffCode.findUniqueOrThrow({ where: { codeHash } });
      const stillLinked = await prismaAdmin.staffIdentity.count({
        where: {
          identityId: handoff.identityId,
          staffId: handoff.staffId,
          tenantId: handoff.tenantId,
        },
      });
      if (stillLinked !== 1) return reject('IDENTITY_BINDING_INVALID');
      await prismaAdmin.authEvent.create({
        data: {
          eventType: 'TENANT_SWITCH',
          outcome: 'SUCCESS',
          identityId: handoff.identityId,
          staffId: handoff.staffId,
          tenantSlug: handoff.tenantSlug,
        },
      });
      const pickerCookie = serializeCentralCookie(
        TENANT_PICKER_COOKIE,
        await signTenantPicker(handoff.identityId, env.JWT_SECRET),
        TENANT_PICKER_TTL_SECONDS,
        cookiesAreSecure(),
      );
      if (parsed.data.next === 'tambah' && env.SELF_SIGNUP_ENABLED) {
        const identity = await prismaAdmin.accountIdentity.findUniqueOrThrow({
          where: { id: handoff.identityId },
          select: { id: true, email: true },
        });
        reply.header('set-cookie', [pickerCookie, await addTenantDraftCookie(identity)]);
        return reply.redirect('/daftar/usaha', 302);
      }
      reply.header('set-cookie', pickerCookie);
      return reply.redirect(`/pilih-tenant?dari=${encodeURIComponent(handoff.tenantSlug)}`, 302);
    },
  );
}
