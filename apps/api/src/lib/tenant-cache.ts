/**
 * Cache tenant per slug untuk plugin tenant-context: satu proses melayani semua subdomain toko, jadi
 * tiap request tidak perlu membaca tabel tenants. Hanya tenant yang ada yang di-cache (toko baru
 * langsung terlihat); setiap tulis ke tabel tenants lewat prismaAdmin mengosongkan cache (lib/prisma).
 */
export type CachedTenant = { id: string; slug: string; status: string };

const TTL_MS = 30_000;
const MAX_ENTRIES = 1_000;
const cache = new Map<string, { tenant: CachedTenant; expiresAt: number }>();

export function getCachedTenant(slug: string, now = Date.now()): CachedTenant | undefined {
  const entry = cache.get(slug);
  if (!entry) return undefined;
  if (entry.expiresAt <= now) {
    cache.delete(slug);
    return undefined;
  }
  return entry.tenant;
}

export function setCachedTenant(tenant: CachedTenant, now = Date.now()): void {
  // Map menjaga urutan sisip: entri tertua dibuang saat penuh.
  if (cache.size >= MAX_ENTRIES && !cache.has(tenant.slug)) {
    const oldest = cache.keys().next().value;
    if (oldest !== undefined) cache.delete(oldest);
  }
  cache.set(tenant.slug, { tenant, expiresAt: now + TTL_MS });
}

/** Tanpa slug: kosongkan semua (dipakai setelah update/delete tenant yang slug-nya tidak diketahui). */
export function invalidateTenantCache(slug?: string): void {
  if (slug) cache.delete(slug);
  else cache.clear();
}
