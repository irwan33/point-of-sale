import type { FeatureCode, PlanCode } from './saas';

export interface PlanCatalogEntry {
  code: PlanCode;
  name: string;
  price: number;
  maxOutlets: number;
  maxStaff: number | null;
  maxProducts: number | null;
  features: readonly FeatureCode[];
}

/** Fitur yang sebelum 2026-12-04 tidak dikunci; semua paket lama mendapatkannya agar tidak ada tenant yang kehilangan akses. */
export const UNGATED_BEFORE_BASIC = ['inv', 'mod', 'bal', 'cash', 'close', 'buy', 'asset', 'loan', 'equity', 'audit', 'multi'] as const satisfies readonly FeatureCode[];

export const PLAN_CATALOG = [
  // Paket pendaftaran mandiri (keputusan pemilik 2026-12-01): Rp50.000 per usaha, semua fitur, tanpa batas.
  // shortcut: maxOutlets 100 = batas tertinggi editor paket admin (kolom wajib angka); naikkan bila perlu.
  {
    code: 'USAHA',
    name: 'Per Usaha',
    price: 50_000,
    maxOutlets: 100,
    maxStaff: null,
    maxProducts: null,
    features: ['hpp', 'qr', 'kds', 'web', 'crm', 'exp', ...UNGATED_BEFORE_BASIC],
  },
  {
    code: 'STARTER',
    name: 'Starter',
    price: 99_000,
    maxOutlets: 1,
    maxStaff: 2,
    maxProducts: 50,
    features: [...UNGATED_BEFORE_BASIC],
  },
  {
    code: 'GROWTH',
    name: 'Growth',
    price: 249_000,
    maxOutlets: 1,
    maxStaff: 6,
    maxProducts: 300,
    features: ['hpp', 'qr', 'kds', 'crm', ...UNGATED_BEFORE_BASIC],
  },
  {
    code: 'PRO',
    name: 'Pro',
    price: 499_000,
    maxOutlets: 3,
    maxStaff: null,
    maxProducts: null,
    features: ['hpp', 'qr', 'kds', 'web', 'crm', 'exp', ...UNGATED_BEFORE_BASIC],
  },
] as const satisfies readonly PlanCatalogEntry[];

export const PLAN_CATALOG_BY_CODE = Object.fromEntries(
  PLAN_CATALOG.map((plan) => [plan.code, plan]),
) as Record<PlanCode, (typeof PLAN_CATALOG)[number]>;
