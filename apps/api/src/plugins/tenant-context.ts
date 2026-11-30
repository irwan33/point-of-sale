import { parseHost, resolveHost } from '@pos/shared';
import type { FastifyInstance } from 'fastify';

import { getEnv } from '../env';
import { badRequest, forbidden, notFound } from '../lib/errors';
import { prismaAdmin } from '../lib/prisma';
import { runWithTenantContext } from '../lib/tenant-context';

function firstHeader(value: string | string[] | undefined): string | undefined {
  if (Array.isArray(value)) {
    return value[0];
  }
  return value;
}

function normalizedSlug(value: string | string[] | undefined): string | null {
  const header = firstHeader(value)?.trim().toLowerCase();
  return header ? header : null;
}

export async function registerTenantContext(app: FastifyInstance): Promise<void> {
  const domain = getEnv().domain;

  app.addHook('onRequest', (request, _reply, done) => {
    if (request.url === '/health' || request.url.startsWith('/docs') || request.url.startsWith('/documentation')) {
      done();
      return;
    }

    const rawHost =
      (domain.trustProxy ? firstHeader(request.headers['x-forwarded-host']) : undefined) ??
      request.headers.host ??
      '';
    if (!parseHost(rawHost)) {
      done(notFound('Host tidak dikenali.'));
      return;
    }

    if (
      request.url.startsWith('/api/v1/public/newsletter') ||
      request.url.startsWith('/api/v1/public/register/') ||
      request.url.startsWith('/api/v1/public/invitations/') ||
      request.url.startsWith('/api/v1/auth/google/tenants') ||
      request.url.startsWith('/api/v1/auth/google/select-tenant') ||
      request.url.startsWith('/api/v1/auth/google/start') ||
      request.url.startsWith('/api/v1/auth/google/callback') ||
      request.url.startsWith('/api/v1/auth/google/health') ||
      request.url.startsWith('/docs') ||
      request.url.startsWith('/documentation')
    ) {
      done();
      return;
    }

    const forwardedHost = domain.trustProxy
      ? firstHeader(request.headers['x-forwarded-host'])
      : undefined;
    const host = forwardedHost ?? request.headers.host ?? '';
    const resolved = resolveHost(host, domain.baseDomain, domain.adminSubdomain);

    if (resolved.kind === 'invalid') {
      done(notFound('Host tidak dikenali. Gunakan subdomain tenant atau admin yang valid.'));
      return;
    }

    if (resolved.kind === 'admin') {
      runWithTenantContext({ source: 'host' }, () => done());
      return;
    }

    const headerSlug = normalizedSlug(request.headers['x-tenant-slug']);
    let slug: string;

    if (resolved.kind === 'root') {
      if (!headerSlug) {
        runWithTenantContext({ source: 'host' }, () => done());
        return;
      }

      const headerResolved = resolveHost(
        `${headerSlug}.${domain.baseDomain}`,
        domain.baseDomain,
        domain.adminSubdomain,
      );

      if (headerResolved.kind !== 'tenant' || headerResolved.slug !== headerSlug) {
        done(badRequest('Header tenant tidak valid.'));
        return;
      }

      slug = headerResolved.slug;
    } else {
      slug = resolved.slug;

      if (headerSlug) {
        const headerResolved = resolveHost(
          `${headerSlug}.${domain.baseDomain}`,
          domain.baseDomain,
          domain.adminSubdomain,
        );

        if (headerResolved.kind !== 'tenant' || headerResolved.slug !== headerSlug) {
          done(badRequest('Header tenant tidak valid.'));
          return;
        }

        if (slug !== headerResolved.slug) {
          done(badRequest('Header tenant tidak cocok dengan Host.'));
          return;
        }
      }
    }

    prismaAdmin.tenant
      .findUnique({
        where: { slug },
        select: { id: true, slug: true, status: true },
      })
      .then((tenant) => {
        if (!tenant) {
          done(notFound(`Tenant ${slug} tidak ditemukan.`));
          return;
        }

        if (tenant.status === 'SUSPENDED' || tenant.status === 'TERMINATED') {
          done(
            forbidden(
              `Tenant ${slug} tidak aktif (${tenant.status}). Hubungi admin untuk mengaktifkan kembali.`,
            ),
          );
          return;
        }

        runWithTenantContext(
          { tenantId: tenant.id, tenantSlug: tenant.slug, source: 'host' },
          () => done(),
        );
      })
      .catch((error: unknown) => done(error as Error));
  });
}
