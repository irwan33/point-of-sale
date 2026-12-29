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
  };
  menus: { name: string; action: ProductImportAction; rows: number[] }[];
  issues: ProductImportIssue[];
  ingredientChanges: { name: string; oldCost: number; newCost: number; menus: number }[];
  saved?: {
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
