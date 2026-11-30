import { parseHost } from '@pos/shared';

import { assertTenantSlug, normalizeTenantSlug } from './tenant-provisioning';

export function buildTenantHandoffUrl(input: {
  slug: string;
  baseDomain: string;
  centralUrl: string;
  code: string;
}): URL {
  const normalized = normalizeTenantSlug(input.slug);
  if (normalized !== input.slug) throw new Error('Slug tenant tidak valid.');
  assertTenantSlug(normalized);
  const central = new URL(input.centralUrl);
  const port = central.port ? `:${central.port}` : '';
  const parsed = parseHost(`${normalized}.${input.baseDomain}${port}`);
  if (!parsed || parsed.hostname !== `${normalized}.${input.baseDomain}`) {
    throw new Error('Host tujuan handoff tidak valid.');
  }
  const host = parsed.hostname;
  const url = new URL(`${central.protocol}//${host}${port}/api/v1/auth/google/handoff`);
  url.searchParams.set('code', input.code);
  return url;
}
