import { z } from 'zod';

import { MAX_MONEY_VALUE } from '../constants/limits';
import { uuidSchema } from './common';

/** Sama dengan batas `modifierIds` per baris pesanan (order.ts). */
export const MAX_MODIFIER_GROUP_SELECT = 20;

export const displayOrderSchema = z.number().int('Urutan harus bilangan bulat').min(0).max(9999);

const selectSchema = z.number().int('Harus bilangan bulat');
const MIN_GT_MAX = 'Minimal tidak boleh lebih besar dari maksimal';

export const createModifierGroupSchema = z
  .object({
    name: z.string().trim().min(1, 'Nama grup wajib diisi').max(60, 'Nama grup maksimal 60 karakter'),
    minSelect: selectSchema.min(0, 'Minimal tidak boleh negatif').max(MAX_MODIFIER_GROUP_SELECT).default(0),
    maxSelect: selectSchema
      .min(1, 'Maksimal minimal 1')
      .max(MAX_MODIFIER_GROUP_SELECT, `Maksimal tidak boleh lebih dari ${MAX_MODIFIER_GROUP_SELECT}`)
      .default(1),
    sortOrder: displayOrderSchema.default(0),
    isActive: z.boolean().default(true),
  })
  .refine((v) => v.minSelect <= v.maxSelect, { message: MIN_GT_MAX, path: ['minSelect'] });

/** Server memeriksa ulang minimal <= maksimal terhadap nilai tersimpan bila hanya salah satu dikirim. */
export const updateModifierGroupSchema = z
  .object({
    name: z.string().trim().min(1, 'Nama grup wajib diisi').max(60, 'Nama grup maksimal 60 karakter').optional(),
    minSelect: selectSchema.min(0, 'Minimal tidak boleh negatif').max(MAX_MODIFIER_GROUP_SELECT).optional(),
    maxSelect: selectSchema
      .min(1, 'Maksimal minimal 1')
      .max(MAX_MODIFIER_GROUP_SELECT, `Maksimal tidak boleh lebih dari ${MAX_MODIFIER_GROUP_SELECT}`)
      .optional(),
    sortOrder: displayOrderSchema.optional(),
    isActive: z.boolean().optional(),
  })
  .refine((v) => Object.keys(v).length > 0, 'Tidak ada perubahan')
  .refine((v) => v.minSelect === undefined || v.maxSelect === undefined || v.minSelect <= v.maxSelect, {
    message: MIN_GT_MAX,
    path: ['minSelect'],
  });

/** Isi grup sekaligus urutannya: daftar ini menjadi anggota grup (urutan = posisi); anggota lama yang tidak disebut dilepas dari grup. */
export const modifierGroupMembersSchema = z.object({
  modifierIds: z.array(uuidSchema).max(100),
});

const optionNameSchema = z.string().trim().min(1, 'Nama pilihan wajib diisi').max(60, 'Nama pilihan maksimal 60 karakter');
const optionPriceSchema = z
  .number({ invalid_type_error: 'Harga harus angka' })
  .int('Harga tambahan harus Rupiah bulat.')
  .min(0, 'Harga tidak boleh negatif')
  .max(MAX_MONEY_VALUE, 'Harga terlalu besar')
  .default(0);

/** Batas pilihan per grup baru, sama dengan batas pemilihan (P-012a). */
export const MAX_MODIFIER_GROUP_OPTIONS = MAX_MODIFIER_GROUP_SELECT;

/**
 * POST /products/:id/modifier-groups: grup baru + pilihan berurut + terpasang ke menu, satu transaksi (P-012a).
 * Nama pilihan dibandingkan tanpa beda huruf besar/kecil, sama seperti batasan unik basis data.
 */
export const productModifierGroupCreateSchema = z
  .object({
    name: z.string().trim().min(1, 'Nama grup wajib diisi').max(60, 'Nama grup maksimal 60 karakter'),
    minSelect: selectSchema.min(0, 'Minimal tidak boleh negatif').max(MAX_MODIFIER_GROUP_SELECT).default(0),
    maxSelect: selectSchema
      .min(1, 'Maksimal minimal 1')
      .max(MAX_MODIFIER_GROUP_SELECT, `Maksimal tidak boleh lebih dari ${MAX_MODIFIER_GROUP_SELECT}`)
      .default(1),
    options: z
      .array(z.object({ name: optionNameSchema, price: optionPriceSchema }))
      .min(1, 'Isi minimal 1 pilihan')
      .max(MAX_MODIFIER_GROUP_OPTIONS, `Pilihan maksimal ${MAX_MODIFIER_GROUP_OPTIONS}`),
  })
  .superRefine((v, ctx) => {
    if (v.minSelect > v.maxSelect) ctx.addIssue({ code: z.ZodIssueCode.custom, message: MIN_GT_MAX, path: ['minSelect'] });
    if (v.minSelect > v.options.length) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: `Minimal pilih ${v.minSelect}, tetapi pilihan hanya ${v.options.length}`,
        path: ['minSelect'],
      });
    }
    const seen = new Set<string>();
    v.options.forEach((option, index) => {
      const key = option.name.toLowerCase();
      if (seen.has(key)) {
        ctx.addIssue({ code: z.ZodIssueCode.custom, message: 'Nama tambahan sudah dipakai.', path: ['options', index, 'name'] });
      }
      seen.add(key);
    });
  });

/** POST /products/:id/modifier-options: satu pilihan baru (di grup atau tanpa grup), terpasang ke menu ini saja. */
export const productModifierOptionCreateSchema = z.object({
  name: optionNameSchema,
  price: optionPriceSchema,
  /** Grup di outlet yang sama; null/tidak dikirim = Tambahan tanpa grup. */
  groupId: uuidSchema.nullable().optional(),
});

/** Param POST /products/:id/modifier-groups/:groupId (pasang grup yang sudah ada, hanya menambah). */
export const productModifierGroupParamSchema = z.object({ id: uuidSchema, groupId: uuidSchema });

export const modifierGroupIdParamSchema = z.object({ id: uuidSchema });

export type CreateModifierGroupInput = z.infer<typeof createModifierGroupSchema>;
export type UpdateModifierGroupInput = z.infer<typeof updateModifierGroupSchema>;
export type ModifierGroupMembersInput = z.infer<typeof modifierGroupMembersSchema>;
export type ProductModifierGroupCreateInput = z.input<typeof productModifierGroupCreateSchema>;
export type ProductModifierOptionCreateInput = z.input<typeof productModifierOptionCreateSchema>;

/** Respons GET/POST/PATCH /modifier-groups. */
export interface ModifierGroupResponse {
  id: string;
  name: string;
  minSelect: number;
  maxSelect: number;
  sortOrder: number;
  isActive: boolean;
  /** Semua modifier (aktif dan nonaktif) di grup, urut sortOrder lalu nama. */
  modifiers: Array<{ id: string; name: string; price: number; isActive: boolean; sortOrder: number }>;
  createdAt: string;
  updatedAt: string;
}

/** Grup di respons produk (`modifierGroups`), urut sortOrder lalu nama. */
export interface ProductModifierGroup {
  id: string;
  name: string;
  minSelect: number;
  maxSelect: number;
  sortOrder: number;
}

/** Item `modifiers` di respons produk: bentuk lama {id,name,price} + groupId/sortOrder. */
export interface ProductModifierOption {
  id: string;
  name: string;
  price: number;
  groupId: string | null;
  sortOrder: number;
}

type GroupRule = Pick<ProductModifierGroup, 'name' | 'minSelect' | 'maxSelect'>;

/** Keterangan aturan untuk pemilih: "Wajib pilih 1", "Pilih 1 sampai 3", "Opsional, maks 2". */
export function describeModifierGroupRule(group: GroupRule): string {
  if (group.minSelect === 0) return `Opsional, maks ${group.maxSelect}`;
  if (group.minSelect === group.maxSelect) return `Wajib pilih ${group.minSelect}`;
  return `Pilih ${group.minSelect} sampai ${group.maxSelect}`;
}

/** Pesan pelanggaran yang sama di server dan klien; null bila `count` (pilihan berbeda) memenuhi aturan. */
export function modifierGroupRuleError(group: GroupRule, count: number): string | null {
  if (count >= group.minSelect && count <= group.maxSelect) return null;
  if (group.minSelect === group.maxSelect) return `${group.name}: pilih tepat ${group.minSelect}`;
  if (group.minSelect === 0) return `${group.name}: maksimal ${group.maxSelect}`;
  return `${group.name}: pilih ${group.minSelect} sampai ${group.maxSelect}`;
}
