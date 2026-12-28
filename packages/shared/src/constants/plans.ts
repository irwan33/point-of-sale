import { formatIDR } from '../utils/money';

import type { FeatureCode, PlanCode } from './saas';

export interface PlanCatalogEntry {
  code: PlanCode;
  name: string;
  /** Nama yang tampil di UI; kode internal tetap dipakai API (USAHA tampil sebagai "Expert"). */
  displayName: string;
  price: number;
  maxOutlets: number;
  maxStaff: number | null;
  maxProducts: number | null;
  features: readonly FeatureCode[];
  /** Fitur untuk kartu pilih paket (wizard dan landing); tes memastikan setiap nama fitur paket tertulis. */
  highlights?: readonly string[];
}

/** Masa trial pendaftaran mandiri dan tambah usaha (hari). */
export const TRIAL_DAYS = 14;

/** Fitur yang sebelum 2026-12-04 tidak dikunci; semua paket lama mendapatkannya agar tidak ada tenant yang kehilangan akses. */
export const UNGATED_BEFORE_BASIC = ['inv', 'mod', 'bal', 'cash', 'close', 'buy', 'asset', 'loan', 'equity', 'audit', 'multi', 'backup'] as const satisfies readonly FeatureCode[];

/** Harga per usaha per bulan (Rupiah). Konstanta terpisah walau nilainya sama (keputusan K7, 2026-12-04). */
export const PLAN_PRICE_BASIC = 50_000;
export const PLAN_PRICE_USAHA = 50_000;

/** Batas BASIC (K6, belum final): konstanta ada, nilai null = tanpa batas. Bahan belum punya penegakan batas. */
export const BASIC_MAX_STAFF: number | null = null;
export const BASIC_MAX_PRODUCTS: number | null = null;
export const BASIC_MAX_INGREDIENTS: number | null = null;

export const PLAN_CATALOG = [
  // Paket pendaftaran mandiri tanpa modul lanjutan (K4, 2026-12-04): satu outlet per usaha.
  {
    code: 'BASIC',
    name: 'Basic',
    displayName: 'Basic',
    price: PLAN_PRICE_BASIC,
    maxOutlets: 1,
    maxStaff: BASIC_MAX_STAFF,
    maxProducts: BASIC_MAX_PRODUCTS,
    features: ['kds'],
    highlights: ['Kasir, pesanan, dan layar dapur (KDS)', 'Menu dengan HPP manual dan margin', 'Laba rugi, arus kas, dan biaya operasional'],
  },
  // Paket pendaftaran mandiri (keputusan pemilik 2026-12-01): Rp50.000 per usaha, semua fitur, tanpa batas.
  // shortcut: maxOutlets 100 = batas tertinggi editor paket admin (kolom wajib angka); naikkan bila perlu.
  {
    code: 'USAHA',
    name: 'Per Usaha',
    displayName: 'Expert',
    price: PLAN_PRICE_USAHA,
    maxOutlets: 100,
    maxStaff: null,
    maxProducts: null,
    features: ['hpp', 'qr', 'kds', 'web', 'crm', 'exp', ...UNGATED_BEFORE_BASIC],
    highlights: [
      'Semua fitur Basic',
      'Resep & HPP, inventori & stok, dan modifier menu',
      'QR meja, pesanan website, dan data pelanggan (CRM)',
      'Neraca, hitung kas, tutup periode, dan modal pemilik',
      'Pembelian & supplier, aset tetap, dan pinjaman',
      'Multi-usaha, jejak audit, ekspor laporan, dan ekspor lengkap',
    ],
  },
] as const satisfies readonly PlanCatalogEntry[];

export const PLAN_CATALOG_BY_CODE = Object.fromEntries(
  PLAN_CATALOG.map((plan) => [plan.code, plan]),
) as Record<PlanCode, (typeof PLAN_CATALOG)[number]>;

/** Nama tampilan paket dari konfigurasi; paket buatan admin di luar katalog memakai nama di database. */
export function planDisplayName(code: string, fallbackName: string): string {
  return (PLAN_CATALOG_BY_CODE as Record<string, PlanCatalogEntry | undefined>)[code]?.displayName ?? fallbackName;
}

/** Paket yang ditawarkan ke pendaftar baru (wizard dan landing), berurutan. */
export const SIGNUP_PLAN_CODES = ['BASIC', 'USAHA'] as const satisfies readonly PlanCode[];

export interface SignupPlanCard {
  code: (typeof SIGNUP_PLAN_CODES)[number];
  name: string;
  price: number;
  priceText: string;
  trialDays: number;
  highlights: readonly string[];
}

/** Kartu paket pendaftaran (wizard Langkah 3 dan landing) dari satu konfigurasi paket. */
export function signupPlanCards(catalog: readonly PlanCatalogEntry[] = PLAN_CATALOG): SignupPlanCard[] {
  return SIGNUP_PLAN_CODES.map((code) => {
    const plan = catalog.find((entry) => entry.code === code);
    if (!plan) throw new Error(`Paket ${code} tidak ada di konfigurasi.`);
    return {
      code,
      name: plan.displayName,
      price: plan.price,
      priceText: formatIDR(plan.price),
      trialDays: TRIAL_DAYS,
      highlights: plan.highlights ?? [],
    };
  });
}
