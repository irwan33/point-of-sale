import { createHash, randomBytes } from 'node:crypto';

import { z } from 'zod';

import { getEnv } from '../../env';
import {
  readTenantPicker,
  redirectToAuthError,
  serializeCentralCookie,
  TENANT_PICKER_COOKIE,
  wantsHtml,
} from '../../lib/browser-auth';
import { forbidden, unauthorized } from '../../lib/errors';
import { success } from '../../lib/http';
import { prismaAdmin } from '../../lib/prisma';
import { cookiesAreSecure } from '../../lib/session-cookies';
import { buildTenantHandoffUrl } from '../../lib/tenant-url';
import type { AppInstance } from '../../types';

export type EligibleTenant = { slug: string; name: string; tenantId: string; staffId: string; role: 'OWNER' | 'MANAGER' };

/** Tenant yang boleh dimasuki identitas: staf aktif OWNER/MANAGER tertaut, tenant tidak SUSPENDED/TERMINATED. */
export async function loadEligibleTenants(identityId: string): Promise<EligibleTenant[]> {
  const links = await prismaAdmin.staffGoogleIdentity.findMany({
    where: { identityId },
    select: { staffId: true, tenantId: true },
  });
  if (links.length === 0) return [];
  const staff = await prismaAdmin.staff.findMany({
    where: { id: { in: links.map((link) => link.staffId) }, isActive: true },
    include: { tenant: { select: { slug: true, name: true, status: true } } },
    orderBy: { createdAt: 'asc' },
  });
  const tenants = new Map<string, EligibleTenant>();
  for (const member of staff) {
    if (!links.some((link) => link.staffId === member.id && link.tenantId === member.tenantId)) continue;
    if (member.role !== 'OWNER' && member.role !== 'MANAGER') continue;
    if (member.tenant.status === 'SUSPENDED' || member.tenant.status === 'TERMINATED') continue;
    if (tenants.has(member.tenant.slug)) continue;
    tenants.set(member.tenant.slug, {
      slug: member.tenant.slug,
      name: member.tenant.name,
      tenantId: member.tenantId,
      staffId: member.id,
      role: member.role,
    });
  }
  return [...tenants.values()];
}

const selectSchema = z.object({ tenant: z.string().trim().min(1).max(63) });

function parseUrlEncoded(_request: unknown, body: string, done: (error: Error | null, value?: unknown) => void) {
  done(null, Object.fromEntries(new URLSearchParams(body)));
}

export async function googleTenantPickerRoutes(app: AppInstance): Promise<void> {
  app.get('/auth/google/tenants', { schema: { tags: ['Auth'], summary: 'Daftar tenant pemilih' } }, async (request, reply) => {
    reply.header('cache-control', 'no-store');
    const identityId = await readTenantPicker(request, getEnv().JWT_SECRET);
    if (!identityId) throw unauthorized('Sesi pemilih tenant kedaluwarsa.');
    const tenants = await loadEligibleTenants(identityId);
    return success({ tenants: tenants.map(({ slug, name, role }) => ({ slug, name, role })) });
  });

  // Parser form hanya di lingkup plugin ini agar endpoint JSON lain tetap menolak form lintas situs.
  await app.register(async (scoped) => {
    scoped.addContentTypeParser('application/x-www-form-urlencoded', { parseAs: 'string', bodyLimit: 1024 }, parseUrlEncoded);
    scoped.post(
      '/auth/google/select-tenant',
      { schema: { tags: ['Auth'], summary: 'Pilih tenant lalu handoff' }, bodyLimit: 1024 },
      async (request, reply) => {
        const env = getEnv();
        const html = wantsHtml(request);
        const reject = async (reason: string, identityId: string | null) => {
          await prismaAdmin.authEvent.create({
            data: { eventType: 'GOOGLE_TENANT_SELECT', outcome: 'FAILURE', identityId, metadata: { reason } },
          });
          if (html) return redirectToAuthError(reply, reason);
          throw reason === 'ORIGIN_INVALID' ? forbidden() : unauthorized('Pilihan tenant tidak valid.');
        };
        const origin = request.headers.origin;
        if (origin !== undefined && origin !== new URL(env.AUTH_CENTRAL_URL).origin) {
          return reject('ORIGIN_INVALID', null);
        }
        const identityId = await readTenantPicker(request, env.JWT_SECRET);
        if (!identityId) return reject('PICKER_SESSION_INVALID', null);
        const parsed = selectSchema.safeParse(request.body);
        const selected = parsed.success
          ? (await loadEligibleTenants(identityId)).find((tenant) => tenant.slug === parsed.data.tenant)
          : undefined;
        if (!selected) return reject('TENANT_SELECTION_INVALID', identityId);

        const code = randomBytes(32).toString('base64url');
        const issuedAt = new Date();
        await prismaAdmin.handoffCode.create({
          data: {
            codeHash: createHash('sha256').update(code).digest('hex'),
            identityId,
            staffId: selected.staffId,
            tenantId: selected.tenantId,
            tenantSlug: selected.slug,
            createdAt: issuedAt,
            expiresAt: new Date(issuedAt.getTime() + 60_000),
          },
        });
        await prismaAdmin.authEvent.create({
          data: {
            eventType: 'GOOGLE_TENANT_SELECT',
            outcome: 'SUCCESS',
            identityId,
            staffId: selected.staffId,
            tenantSlug: selected.slug,
          },
        });
        const handoffUrl = buildTenantHandoffUrl({
          slug: selected.slug,
          baseDomain: env.domain.baseDomain,
          centralUrl: env.AUTH_CENTRAL_URL,
          code,
        });
        reply.header('cache-control', 'no-store');
        reply.header('referrer-policy', 'no-referrer');
        reply.header('set-cookie', serializeCentralCookie(TENANT_PICKER_COOKIE, '', 0, cookiesAreSecure()));
        if (!html) return success({ redirectUrl: handoffUrl.toString() });
        return reply.redirect(handoffUrl.toString(), 302);
      },
    );
  });
}
