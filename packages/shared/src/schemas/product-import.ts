import { z } from 'zod';

import { MAX_MONEY_VALUE } from '../constants/limits';
import type { ProductChannel } from '../constants/channels';
import { moneySchema, quantitySchema } from './common';
import { productChannelSchema } from './product';

/** Satuan yang boleh dipakai berkas impor menu (P-007). */
export const PRODUCT_IMPORT_UNITS = ['g', 'ml', 'pcs'] as const;
export type ProductImportUnit = (typeof PRODUCT_IMPORT_UNITS)[number];

const MAX_IMPORT_ROWS = 500;

const fourDecimals = (value: number) => Math.abs(value * 10_000 - Math.round(value * 10_000)) < 1e-6;

export const productImportRowSchema = z.object({
  row: z.number().int().min(2),
  menuName: z.string().trim().min(1, 'Nama menu wajib diisi').max(80, 'Nama menu maksimal 80 huruf'),
  // Batas 40 huruf kategori diperiksa per menu agar menjadi galat baris, bukan menolak seluruh berkas.
  category: z.string().trim().min(1).max(80).nullable(),
  price: z.number().int('Harga jual harus Rupiah bulat').positive().max(MAX_MONEY_VALUE).nullable(),
  description: z.string().trim().max(200).nullable(),
  channels: z.array(productChannelSchema).max(3).nullable(),
  status: z.enum(['ACTIVE', 'INACTIVE']).nullable(),
  ingredientName: z.string().trim().min(1).max(80).nullable(),
  quantity: quantitySchema.refine(fourDecimals, 'Jumlah maksimal 4 angka desimal').nullable(),
  unit: z.enum(PRODUCT_IMPORT_UNITS).nullable(),
  ingredientCost: moneySchema.refine(fourDecimals, 'Harga bahan maksimal 4 angka desimal').nullable(),
});

export const productImportRowErrorSchema = z.object({
  row: z.number().int().min(1),
  menuName: z.string().trim().max(200),
  message: z.string().trim().min(1).max(500),
});

export const productImportRequestSchema = z.object({
  rows: z.array(productImportRowSchema).min(1).max(MAX_IMPORT_ROWS),
  rowErrors: z.array(productImportRowErrorSchema).max(MAX_IMPORT_ROWS).default([]),
  updateIngredientPrices: z.boolean().default(false),
  /** Menu lama yang tidak ada di berkas dihapus permanen (hanya bila berkas bebas galat). */
  replaceAll: z.boolean().default(false),
});

export type ProductImportRow = z.infer<typeof productImportRowSchema>;
export type ProductImportRequest = z.infer<typeof productImportRequestSchema>;

export type ProductImportAction = 'NEW' | 'UPDATE' | 'UNCHANGED' | 'SKIPPED';

export interface ProductImportIssue {
  row: number;
  menuName: string;
  level: 'ERROR' | 'WARNING';
  message: string;
}

export interface ProductImportResult {
  summary: {
    newMenus: number;
    updatedMenus: number;
    unchangedMenus: number;
    skippedMenus: number;
    newIngredients: number;
    ingredientPriceChanges: number;
    hppAffectedMenus: number;
    /** Hanya ada bila mode ganti seluruh menu dipakai: menu lama yang dihapus permanen. */
    removedMenus?: number;
  };
  menus: { name: string; action: ProductImportAction; rows: number[] }[];
  issues: ProductImportIssue[];
  ingredientChanges: { name: string; oldCost: number; newCost: number; menus: number }[];
  /** Hanya ada bila mode ganti seluruh menu dipakai: nama menu yang akan dihapus (maksimal 50, urut abjad). */
  removedNames?: string[];
  saved?: {
    /** Hanya ada bila ada menu lama yang dihapus oleh mode ganti seluruh menu. */
    removed?: number;
    menus: number;
    ingredients: number;
    failed: { menuName: string; rows: number[]; message: string }[];
  };
}

export interface ProductExportRow {
  menuName: string;
  category: string;
  price: number;
  description: string;
  channels: ProductChannel[];
  isActive: boolean;
  ingredientName: string | null;
  quantity: number | null;
  unit: string | null;
  ingredientCost: number | null;
}

// ---------------------------------------------------------------------------
// Basic (P-008): paket tanpa Inventori. Endpoint sama; server memilih mode dari paket tenant.
// Tidak ada tempat untuk bahan atau resep: kunci yang tidak dikenal ditolak (.strict()).

/** Kolom berkas yang hanya ada di format Expert; muatan Basic yang memuatnya ditolak seluruhnya. */
export const PRODUCT_IMPORT_EXPERT_ONLY_KEYS = ['ingredientName', 'quantity', 'unit', 'ingredientCost', 'channels', 'recipe', 'ingredientId'] as const;
/** Kolom yang hanya ada di format Basic; muatan Expert yang memuatnya ditolak seluruhnya. */
export const PRODUCT_IMPORT_BASIC_ONLY_KEYS = ['costPrice', 'stockQty'] as const;

export const PRODUCT_IMPORT_BASIC_FILE_IN_EXPERT = 'Berkas ini untuk paket Basic. Unduh template Expert.';
export const PRODUCT_IMPORT_EXPERT_FILE_IN_BASIC = 'Berkas ini untuk paket Expert (ada kolom bahan). Unduh template Basic.';

export const productImportBasicRowSchema = z
  .object({
    row: z.number().int().min(2),
    menuName: z.string().trim().min(1, 'Nama menu wajib diisi').max(80, 'Nama menu maksimal 80 huruf'),
    // Batas 40 huruf diperiksa per menu agar menjadi galat baris.
    category: z.string().trim().min(1).max(80).nullable(),
    price: z.number().int('Harga jual harus Rupiah bulat').positive().max(MAX_MONEY_VALUE).nullable(),
    /** HPP (modal bahan per porsi); null = sel kosong (menu baru: kosong, menu lama: tidak diubah). */
    costPrice: z.number().int('HPP harus Rupiah bulat').min(0, 'HPP tidak boleh negatif').max(1_000_000_000).nullable(),
    /**
     * Stok; null = sel kosong (wajib untuk menu baru, menu lama: tidak diubah).
     * Minus boleh dikirim: sama dengan stok tersimpan = tidak berubah, selain itu galat baris "Stok tidak boleh negatif".
     */
    stockQty: z.number().int('Stok harus bilangan bulat').min(-1_000_000_000).max(1_000_000, 'Stok maksimal 1.000.000').nullable(),
    description: z.string().trim().max(200).nullable(),
    status: z.enum(['ACTIVE', 'INACTIVE']).nullable(),
  })
  .strict();

export const productImportBasicRequestSchema = z
  .object({
    rows: z.array(productImportBasicRowSchema).min(1).max(MAX_IMPORT_ROWS),
    rowErrors: z.array(productImportRowErrorSchema).max(MAX_IMPORT_ROWS).default([]),
    /** `File.lastModified` (ms epoch) untuk peringatan "berkas lebih tua"; null/tidak ada = tidak diperiksa. */
    fileLastModified: z.number().int().min(0).nullable().default(null),
    /** Menu lama yang tidak ada di berkas dihapus permanen (hanya bila berkas bebas galat). */
    replaceAll: z.boolean().default(false),
  })
  .strict();

export type ProductImportBasicRow = z.infer<typeof productImportBasicRowSchema>;
export type ProductImportBasicRequest = z.input<typeof productImportBasicRequestSchema>;
export type ProductImportBasicParsed = z.output<typeof productImportBasicRequestSchema>;

export interface ProductImportBasicResult {
  summary: {
    newMenus: number;
    updatedMenus: number;
    unchangedMenus: number;
    skippedMenus: number;
    /** Menu lama yang stoknya akan/telah ditimpa. */
    stockChanges: number;
    /** Menu lama yang HPP-nya berubah (layar menampilkan "HPP pesanan lama tidak berubah"). */
    hppChanges: number;
    /** Menu baru berstok 0 (tampil habis di kasir). */
    newMenusOutOfStock: number;
    /** Hanya ada bila mode ganti seluruh menu dipakai: menu lama yang dihapus permanen. */
    removedMenus?: number;
  };
  menus: {
    name: string;
    action: ProductImportAction;
    rows: number[];
    /** Nilai lama -> baru untuk menu lama yang berubah; null = tidak berubah atau menu baru. */
    price: { old: number; new: number } | null;
    costPrice: { old: number | null; new: number } | null;
    stockQty: { old: number | null; new: number } | null;
  }[];
  issues: ProductImportIssue[];
  /** Hanya ada bila mode ganti seluruh menu dipakai: nama menu yang akan dihapus (maksimal 50, urut abjad). */
  removedNames?: string[];
  saved?: {
    /** Hanya ada bila ada menu lama yang dihapus oleh mode ganti seluruh menu. */
    removed?: number;
    menus: number;
    failed: { menuName: string; rows: number[]; message: string }[];
  };
}

/** Satu baris per menu; costPrice null = HPP kosong (ditulis kosong), stockQty apa adanya termasuk minus. */
export interface ProductBasicExportRow {
  menuName: string;
  category: string;
  price: number;
  costPrice: number | null;
  stockQty: number | null;
  description: string;
  isActive: boolean;
}
