/**
 * D5: middleware Host hanya boleh dilewati di dev. Build produksi tanpa
 * NEXT_PUBLIC_BASE_DOMAIN gagal dengan galat yang jelas.
 */
export function assertBaseDomainForBuild(env, app) {
  const value = (env.NEXT_PUBLIC_BASE_DOMAIN ?? '').trim();
  if (env.NODE_ENV === 'production' && !value) {
    throw new Error(
      `[${app}] NEXT_PUBLIC_BASE_DOMAIN wajib diisi untuk build produksi; pemeriksaan Host hanya boleh dilewati di dev.`,
    );
  }
  return value;
}
