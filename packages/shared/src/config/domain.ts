import { z } from 'zod';

import { RESERVED_TENANT_SLUGS } from '../constants/saas';

const LABEL_PATTERN = /^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?$/;
const TENANT_SLUG_PATTERN = /^[a-z0-9](?:[a-z0-9-]{1,61}[a-z0-9])$/;

function normalizeDomain(value: string): string {
  return value.trim().toLowerCase().replace(/^\.+/, '').replace(/\.+$/, '');
}

function stripPort(host: string): string {
  const trimmed = host.trim().toLowerCase().replace(/\.+$/, '');
  const lastColon = trimmed.lastIndexOf(':');
  if (lastColon === -1) {
    return trimmed;
  }

  const portPart = trimmed.slice(lastColon + 1);
  if (/^\d+$/.test(portPart)) {
    return trimmed.slice(0, lastColon).replace(/\.+$/, '');
  }

  return trimmed;
}

function isValidTenantSlug(slug: string): boolean {
  return (
    slug.length >= 3 &&
    slug.length <= 63 &&
    TENANT_SLUG_PATTERN.test(slug) &&
    !slug.includes('--') &&
    !(RESERVED_TENANT_SLUGS as readonly string[]).includes(slug)
  );
}

export type ResolvedHost =
  | { kind: 'admin' }
  | { kind: 'tenant'; slug: string }
  | { kind: 'root' }
  | { kind: 'invalid' };

/**
 * Resolve a Host header value into an admin, tenant, root, or invalid target.
 * Pure function so it can be shared by API, middleware, and local proxy.
 */
export function resolveHost(
  host: string | null | undefined,
  baseDomain: string,
  adminSubdomain = 'admin',
): ResolvedHost {
  if (!host || !baseDomain) {
    return { kind: 'invalid' };
  }

  const hostname = stripPort(host);
  const base = normalizeDomain(baseDomain);

  if (!hostname || !base || hostname.includes(' ') || hostname.startsWith('.')) {
    return { kind: 'invalid' };
  }

  if (hostname === base) {
    return { kind: 'root' };
  }

  const suffix = `.${base}`;
  if (!hostname.endsWith(suffix)) {
    return { kind: 'invalid' };
  }

  const subdomain = hostname.slice(0, -suffix.length);
  if (!subdomain || subdomain.includes('.')) {
    return { kind: 'invalid' };
  }

  if (subdomain === normalizeDomain(adminSubdomain)) {
    return { kind: 'admin' };
  }

  if (!LABEL_PATTERN.test(subdomain) || !isValidTenantSlug(subdomain)) {
    return { kind: 'invalid' };
  }

  return { kind: 'tenant', slug: subdomain };
}

export const baseDomainSchema = z
  .string()
  .trim()
  .min(1, 'BASE_DOMAIN wajib diisi')
  .max(253)
  .refine(
    (value) => !value.includes('://') && !value.includes('/') && !value.includes(':'),
    'BASE_DOMAIN tidak boleh memuat skema, path, atau port',
  );

export const adminSubdomainSchema = z
  .string()
  .trim()
  .toLowerCase()
  .min(1, 'ADMIN_SUBDOMAIN wajib diisi')
  .max(63)
  .regex(LABEL_PATTERN, 'ADMIN_SUBDOMAIN hanya boleh huruf kecil, angka, dan strip');

export const domainConfigSchema = z.object({
  BASE_DOMAIN: baseDomainSchema,
  ADMIN_SUBDOMAIN: adminSubdomainSchema.default('admin'),
  TRUST_PROXY: z
    .enum(['true', 'false'])
    .default('false')
    .transform((value) => value === 'true'),
});

export interface DomainConfig {
  baseDomain: string;
  adminSubdomain: string;
  trustProxy: boolean;
}

export function parseDomainConfig(input: Record<string, string | undefined>): DomainConfig {
  const parsed = domainConfigSchema.parse({
    BASE_DOMAIN: input.BASE_DOMAIN,
    ADMIN_SUBDOMAIN: input.ADMIN_SUBDOMAIN,
    TRUST_PROXY: input.TRUST_PROXY,
  });

  return {
    baseDomain: normalizeDomain(parsed.BASE_DOMAIN),
    adminSubdomain: normalizeDomain(parsed.ADMIN_SUBDOMAIN),
    trustProxy: parsed.TRUST_PROXY,
  };
}

export function buildTenantOrigin(slug: string, config: DomainConfig, protocol = 'https'): string {
  return `${protocol}://${slug}.${config.baseDomain}`;
}

export function buildAdminOrigin(config: DomainConfig, protocol = 'https'): string {
  return `${protocol}://${config.adminSubdomain}.${config.baseDomain}`;
}
