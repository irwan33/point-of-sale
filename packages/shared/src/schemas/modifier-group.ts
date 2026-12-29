import { z } from 'zod';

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

export const modifierGroupIdParamSchema = z.object({ id: uuidSchema });

export type CreateModifierGroupInput = z.infer<typeof createModifierGroupSchema>;
export type UpdateModifierGroupInput = z.infer<typeof updateModifierGroupSchema>;
export type ModifierGroupMembersInput = z.infer<typeof modifierGroupMembersSchema>;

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
