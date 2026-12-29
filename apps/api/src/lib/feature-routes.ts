import { API_PREFIX, type FeatureCode } from '@pos/shared';

/**
 * Daftar tunggal endpoint staf yang dikunci fitur paket (keputusan K2/K4, 2026-12-04).
 * Pola cocok dengan awalan URL rute (tanpa prefix API); paket tanpa fitur itu mendapat 402 fitur_tidak_tersedia.
 * Gerbang lain yang sudah ada: resep/HPP/kapasitas produk (`hpp`) di modul produk, `/tables` (`qr`) di routes.ts,
 * rute publik QR dan website (`qr`/`web`), serta Neraca (`bal`) di laporan keuangan (`asOf`).
 */
export const FEATURE_ROUTES: ReadonlyArray<{ prefix: string; feature: FeatureCode }> = [
  { prefix: '/ingredients', feature: 'inv' },
  { prefix: '/stock-movements', feature: 'inv' },
  { prefix: '/reports/waste', feature: 'inv' },
  { prefix: '/reports/ingredient-usage', feature: 'inv' },
  { prefix: '/reports/stock-reconciliation', feature: 'inv' },
  { prefix: '/reports/ingredient-cost-audit', feature: 'inv' },
  { prefix: '/reports/hpp-backfill', feature: 'inv' },
  { prefix: '/modifiers', feature: 'mod' },
  { prefix: '/modifier-groups', feature: 'mod' },
  { prefix: '/products/:id/modifiers', feature: 'mod' },
  { prefix: '/products/:id/modifier-groups', feature: 'mod' },
  { prefix: '/products/:id/modifier-options', feature: 'mod' },
  { prefix: '/service-requests', feature: 'qr' },
  { prefix: '/suppliers', feature: 'buy' },
  { prefix: '/purchases', feature: 'buy' },
  { prefix: '/cash-counts', feature: 'cash' },
  { prefix: '/period-closes', feature: 'close' },
  { prefix: '/fixed-assets', feature: 'asset' },
  { prefix: '/loans', feature: 'loan' },
  { prefix: '/equity', feature: 'equity' },
  { prefix: '/audit-logs', feature: 'audit' },
  { prefix: '/dashboard/businesses', feature: 'multi' },
];

export function featureForRoute(url: string): FeatureCode | null {
  const path = url.startsWith(API_PREFIX) ? url.slice(API_PREFIX.length) : url;
  return (
    FEATURE_ROUTES.find((route) => path === route.prefix || path.startsWith(`${route.prefix}/`))?.feature ?? null
  );
}
