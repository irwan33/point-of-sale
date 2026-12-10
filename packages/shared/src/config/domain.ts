import { z } from 'zod';

import { RESERVED_TENANT_SLUGS } from '../constants/saas';

const LABEL_PATTERN = /^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?$/;
// Slug toko 3-30 karakter (subdomain toko: <slug>.<domain>).
const TENANT_SLUG_PATTERN = /^[a-z0-9](?:[a-z0-9-]{1,28}[a-z0-9])$/;

function normalizeDomain(value: string): string {
  return value.trim().toLowerCase().replace(/^\.+/, '').replace(/\.+$/, '');
}

const HOST_LABEL_PATTERN = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/;

export interface ParsedHost {
  hostname: string;
  port: string | null;
}

/**
 * Satu-satunya parser Host (D5): huruf kecil, buang port, tiap label wajib cocok pola DNS,
 * tolak IP literal, userinfo, titik di akhir, dan label kosong.
 */
export function parseHost(host: string | null | undefined): ParsedHost | null {
  if (typeof host !== 'string') return null;
  const value = host.trim().toLowerCase();
  if (!value || value.length > 260) return null;
  const match = /^([a-z0-9.-]+)(?::(\d{1,5}))?$/.exec(value);
  if (!match) return null;
  const hostname = match[1]!;
  const port = match[2] ?? null;
  if (port !== null && (Number(port) < 1 || Number(port) > 65_535)) return null;
  if (hostname.length > 253) return null;
  const labels = hostname.split('.');
  if (labels.some((label) => !HOST_LABEL_PATTERN.test(label))) return null;
  if (/^\d+$/.test(labels[labels.length - 1]!)) return null;
  return { hostname, port };
}

function isValidTenantSlug(slug: string): boolean {
  return (
    slug.length >= 3 &&
    slug.length <= 30 &&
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

  const parsed = parseHost(host);
  const base = normalizeDomain(baseDomain);

  if (!parsed || !base) {
    return { kind: 'invalid' };
  }
  const hostname = parsed.hostname;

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
