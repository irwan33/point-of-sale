import { Prisma, createIngredientWithCost, writeIngredientCost } from '@pos/db';
import {
  PRODUCT_CHANNELS,
  type ProductBasicExportRow,
  type ProductChannel,
  type ProductExportRow,
  type ProductImportBasicParsed,
  type ProductImportBasicResult,
  type ProductImportBasicRow,
  type ProductImportAction,
  type ProductImportIssue,
  type ProductImportRequest,
  type ProductImportResult,
  type ProductImportRow,
} from '@pos/shared';

import { writeAudit } from './audit';
import { assertUsageLimitTx, getEntitlements } from './entitlements';
import { AppError, conflict } from './errors';
import { prisma } from './prisma';
import { lockIngredients, withTenantLimitLock } from './transaction';
import type { AuditActor } from '../types';

const SOURCE = 'PRODUCT_IMPORT';
const REASON = 'Impor menu dari berkas CSV';

/** Nama dibandingkan tanpa beda huruf besar/kecil dan spasi berlebih. */
export function normalizeName(value: string): string {
  return value.trim().replace(/\s+/g, ' ').toLowerCase();
}

const round4 = (value: number) => Math.round(value * 10_000);
const sameAmount = (a: number, b: number) => round4(a) === round4(b);
const rupiah = (value: number) => `Rp ${value.toLocaleString('id-ID', { maximumFractionDigits: 4 })}`;
const channelLabel: Record<ProductChannel, string> = { POS: 'Kasir', QR: 'QR', WEB: 'Web' };
const sortChannels = (channels: readonly ProductChannel[]) =>
  PRODUCT_CHANNELS.filter((channel) => channels.includes(channel));

type StoredProduct = Prisma.ProductGetPayload<{
  include: { channels: true; recipeItems: { select: { ingredientId: true; quantity: true } } };
}>;
type StoredIngredient = Prisma.IngredientGetPayload<{
  select: {
    id: true;
    name: true;
    baseUnit: true;
    costPerBaseUnit: true;
    isActive: true;
    recipeItems: { select: { productId: true } };
  };
}>;

interface IngredientPlan {
  key: string;
  name: string;
  unit: string | null;
  unitRow: number;
  cost: number | null;
  costRow: number;
  existing: StoredIngredient | null;
  uses: { menuKey: string; row: number; menuName: string }[];
  error: string | null;
}

interface MenuPlan {
  key: string;
  name: string;
  rows: ProductImportRow[];
  action: ProductImportAction;
  existing: StoredProduct | null;
  categoryKey: string;
  categoryName: string;
  categoryId: string | null;
  price: number;
  description: string | null;
  channels: ProductChannel[] | null;
  status: 'ACTIVE' | 'INACTIVE' | null;
  lines: { ingredientKey: string; quantity: number }[];
  isTracked: boolean;
  recipeChanged: boolean;
  channelsChanged: boolean;
}

export interface ProductImportPlan {
  result: ProductImportResult;
  removals: MenuRemoval[];
  menus: MenuPlan[];
  ingredients: Map<string, IngredientPlan>;
  priceUpdates: { ingredient: StoredIngredient; newCost: number; rows: number[] }[];
}

interface MenuRemoval {
  id: string;
  name: string;
}

const MAX_LISTED_REMOVALS = 50;
export const REPLACE_ALL_BLOCKED = 'Ganti seluruh menu tidak dijalankan selama berkas masih punya galat. Perbaiki galat lalu periksa lagi.';

/**
 * Mode "ganti seluruh menu": menu lama yang namanya tidak ada di berkas. Hanya dijalankan bila berkas bebas galat dan
 * berisi menu, supaya berkas rusak tidak menghapus menu yang gagal terbaca. Harus dipanggil sebelum `issues` diurutkan.
 */
function planRemovals(
  replaceAll: boolean,
  products: readonly MenuRemoval[],
  fileMenuNames: readonly string[],
  issues: ProductImportIssue[],
): MenuRemoval[] {
  if (!replaceAll) return [];
  if (fileMenuNames.length === 0 || issues.some((issue) => issue.level === 'ERROR')) {
    issues.push({ row: 0, menuName: '', level: 'ERROR', message: REPLACE_ALL_BLOCKED });
    return [];
  }
  const keep = new Set(fileMenuNames.map(normalizeName));
  return products.filter((product) => !keep.has(normalizeName(product.name))).map(({ id, name }) => ({ id, name }));
}

const removedNames = (removals: readonly MenuRemoval[]) =>
  removals.map((menu) => menu.name).sort((a, b) => a.localeCompare(b, 'id')).slice(0, MAX_LISTED_REMOVALS);

/** Hapus permanen satu menu per transaksi bersama jejak audit; kanal, resep, dan pilihan ikut terhapus, riwayat pesanan tetap (nama dan harga tersimpan di barisnya). */
async function removeMenus(
  store: { id: string; tenantId: string },
  removals: readonly MenuRemoval[],
  actor: AuditActor,
  log: { error: (obj: unknown, msg: string) => void },
  failed: { menuName: string; rows: number[]; message: string }[],
): Promise<number> {
  let removed = 0;
  for (const menu of removals) {
    try {
      const gone = await prisma.$transaction(async (tx) => {
        const result = await tx.product.deleteMany({ where: { id: menu.id, storeId: store.id } });
        if (result.count === 0) return false;
        await tx.auditLog.create({
          data: {
            tenantId: store.tenantId,
            storeId: store.id,
            actorStaffId: actor.id ?? null,
            actorName: actor.name,
            action: `Produk ${menu.name} dihapus (impor CSV, ganti seluruh menu)`,
            entityType: 'product',
            entityId: menu.id,
            metadata: { source: SOURCE },
          },
        });
        return true;
      });
      if (gone) removed += 1;
    } catch (error) {
      log.error({ err: error }, 'impor menu: gagal menghapus menu lama');
      failed.push({ menuName: menu.name, rows: [], message: failureMessage(error) });
    }
  }
  return removed;
}

const MENU_FIELDS = [
  { field: 'category', label: 'Kategori' },
  { field: 'price', label: 'Harga jual' },
  { field: 'description', label: 'Deskripsi' },
  { field: 'channels', label: 'Tampil di' },
  { field: 'status', label: 'Status' },
] as const;

function fieldText(field: (typeof MENU_FIELDS)[number]['field'], value: unknown): string {
  if (field === 'price') return rupiah(value as number);
  if (field === 'channels') return (value as ProductChannel[]).map((channel) => channelLabel[channel]).join('|') || 'kosong';
  if (field === 'status') return value === 'ACTIVE' ? 'Aktif' : 'Nonaktif';
  return `"${String(value)}"`;
}

function fieldKey(field: (typeof MENU_FIELDS)[number]['field'], value: unknown): string {
  if (field === 'channels') return sortChannels(value as ProductChannel[]).join('|');
  if (field === 'category') return normalizeName(value as string);
  return String(value);
}

function groupBy<T>(items: readonly T[], key: (item: T) => string): Map<string, T[]> {
  const map = new Map<string, T[]>();
  for (const item of items) {
    const k = key(item);
    map.set(k, [...(map.get(k) ?? []), item]);
  }
  return map;
}

/**
 * Satu-satunya pemeriksa impor: dipakai pratinjau dan simpan. Hanya membaca data outlet aktif.
 */
export async function checkProductImport(
  store: { id: string; tenantId: string },
  input: ProductImportRequest,
): Promise<ProductImportPlan> {
  const [products, storedIngredients, categories, entitlements, activeProducts] = await Promise.all([
    prisma.product.findMany({
      where: { storeId: store.id },
      include: { channels: true, recipeItems: { select: { ingredientId: true, quantity: true } } },
    }),
    prisma.ingredient.findMany({
      where: { storeId: store.id },
      select: {
        id: true,
        name: true,
        baseUnit: true,
        costPerBaseUnit: true,
        isActive: true,
        recipeItems: { select: { productId: true } },
      },
    }),
    prisma.category.findMany({ where: { storeId: store.id }, select: { id: true, name: true } }),
    getEntitlements(store.tenantId),
    prisma.product.count({ where: { tenantId: store.tenantId, isActive: true } }),
  ]);

  const productsByKey = groupBy(products, (product) => normalizeName(product.name));
  const ingredientsByKey = groupBy(storedIngredients, (ingredient) => normalizeName(ingredient.name));
  const categoriesByKey = groupBy(categories, (category) => normalizeName(category.name));

  const issues: ProductImportIssue[] = [];
  const badMenus = new Set<string>();
  const error = (menuKey: string, row: number, menuName: string, message: string) => {
    badMenus.add(menuKey);
    issues.push({ row, menuName, level: 'ERROR', message: `Baris ${row}, ${menuName}: ${message}` });
  };
  const warn = (row: number, menuName: string, message: string) =>
    issues.push({ row, menuName, level: 'WARNING', message: `Baris ${row}, ${menuName}: ${message}` });

  const groups = groupBy(input.rows, (row) => normalizeName(row.menuName));
  const orphanMenus: ProductImportResult['menus'] = [];
  for (const rowError of input.rowErrors) {
    const key = normalizeName(rowError.menuName);
    badMenus.add(key);
    issues.push({ row: rowError.row, menuName: rowError.menuName, level: 'ERROR', message: rowError.message });
    if (key && !groups.has(key)) {
      const orphan = orphanMenus.find((menu) => normalizeName(menu.name) === key);
      if (orphan) orphan.rows.push(rowError.row);
      else orphanMenus.push({ name: rowError.menuName, action: 'SKIPPED', rows: [rowError.row] });
    }
  }

  // Bahan di seluruh berkas: satuan dan harga harus sama di semua baris.
  const ingredients = new Map<string, IngredientPlan>();
  for (const row of input.rows) {
    if (!row.ingredientName) continue;
    const key = normalizeName(row.ingredientName);
    const menuKey = normalizeName(row.menuName);
    let plan = ingredients.get(key);
    if (!plan) {
      plan = {
        key,
        name: row.ingredientName,
        unit: row.unit,
        unitRow: row.row,
        cost: row.ingredientCost,
        costRow: row.row,
        existing: null,
        uses: [],
        error: null,
      };
      ingredients.set(key, plan);
    } else {
      if (row.unit !== null && plan.unit !== null && row.unit !== plan.unit) {
        plan.error = `Satuan ${plan.name} berbeda antar baris (lihat baris ${plan.unitRow} dan ${row.row}). Samakan.`;
        error(menuKey, row.row, row.menuName, `Satuan ${plan.name} "${row.unit}" berbeda dengan baris ${plan.unitRow} ("${plan.unit}"). Samakan.`);
      } else if (plan.unit === null && row.unit !== null) {
        plan.unit = row.unit;
        plan.unitRow = row.row;
      }
      if (row.ingredientCost !== null && plan.cost !== null && !sameAmount(row.ingredientCost, plan.cost)) {
        plan.error = `Harga ${plan.name} berbeda antar baris (lihat baris ${plan.costRow} dan ${row.row}). Samakan.`;
        error(menuKey, row.row, row.menuName, `Harga bahan ${plan.name} ${rupiah(row.ingredientCost)} berbeda dengan baris ${plan.costRow} (${rupiah(plan.cost)}). Samakan.`);
      } else if (plan.cost === null && row.ingredientCost !== null) {
        plan.cost = row.ingredientCost;
        plan.costRow = row.row;
      }
    }
    plan.uses.push({ menuKey, row: row.row, menuName: row.menuName });
  }

  for (const plan of ingredients.values()) {
    const stored = ingredientsByKey.get(plan.key) ?? [];
    plan.existing = stored[0] ?? null;
    if (plan.error) {
      // sudah dilaporkan di baris yang bentrok
    } else if (stored.length > 1) {
      plan.error = `Ada dua bahan tersimpan bernama ${plan.name}. Ubah salah satu di Inventory.`;
    } else if (plan.existing && !plan.existing.isActive) {
      plan.error = `Bahan ${plan.existing.name} nonaktif. Aktifkan dulu di Inventory atau pakai bahan lain.`;
    } else if (plan.existing && plan.unit !== null && plan.existing.baseUnit.toLowerCase() !== plan.unit) {
      plan.error = `Satuan ${plan.name} di berkas "${plan.unit}" berbeda dengan yang tersimpan "${plan.existing.baseUnit}". Samakan dengan Inventory.`;
    } else if (!plan.existing && plan.cost === null) {
      plan.error = `Bahan baru ${plan.name} belum punya Harga bahan per satuan. Tulis harganya (boleh 0).`;
    }
    if (plan.error) {
      for (const use of plan.uses) {
        if (!issues.some((issue) => issue.row === use.row && issue.level === 'ERROR')) {
          error(use.menuKey, use.row, use.menuName, plan.error);
        }
      }
    }
  }

  const menus: MenuPlan[] = [];
  for (const [key, rows] of groups) {
    const first = rows[0]!;
    const name = first.menuName;
    const values: Record<string, { value: unknown; row: number } | undefined> = {};
    for (const { field, label } of MENU_FIELDS) {
      for (const row of rows) {
        const value = row[field];
        if (value === null) continue;
        const seen = values[field];
        if (!seen) values[field] = { value, row: row.row };
        else if (fieldKey(field, value) !== fieldKey(field, seen.value)) {
          error(key, row.row, name, `${label} ${fieldText(field, value)} berbeda dengan baris ${seen.row} (${fieldText(field, seen.value)}). Samakan.`);
        }
      }
    }
    const categoryName = (values.category?.value as string | undefined) ?? '';
    if (!values.category) error(key, first.row, name, 'Kategori wajib diisi di sedikitnya satu baris menu ini.');
    else if (categoryName.length > 40) error(key, values.category.row, name, 'Kategori maksimal 40 huruf.');
    if (!values.price) error(key, first.row, name, 'Harga jual wajib diisi di sedikitnya satu baris menu ini.');

    const lines: MenuPlan['lines'] = [];
    const lineRows = new Map<string, number>();
    for (const row of rows) {
      if (!row.ingredientName) {
        if (row.quantity !== null || row.unit !== null || row.ingredientCost !== null) {
          error(key, row.row, name, 'Nama bahan kosong, tetapi Jumlah, Satuan, atau Harga bahan terisi. Isi Nama bahan atau kosongkan kolom itu.');
        }
        continue;
      }
      const ingredientKey = normalizeName(row.ingredientName);
      const earlier = lineRows.get(ingredientKey);
      if (earlier !== undefined) {
        error(key, row.row, name, `Bahan ${row.ingredientName} sudah ada di baris ${earlier} untuk menu ini. Gabungkan jadi satu baris.`);
        continue;
      }
      lineRows.set(ingredientKey, row.row);
      if (row.quantity === null) error(key, row.row, name, `Jumlah ${row.ingredientName} wajib diisi.`);
      if (row.unit === null) error(key, row.row, name, `Satuan ${row.ingredientName} wajib diisi (g, ml, atau pcs).`);
      if (row.quantity !== null) lines.push({ ingredientKey, quantity: row.quantity });
    }

    const stored = productsByKey.get(key) ?? [];
    if (stored.length > 1) error(key, first.row, name, `Ada dua menu tersimpan bernama ${name}. Ubah salah satu di Produk.`);

    const categoryKey = normalizeName(categoryName);
    menus.push({
      key,
      name,
      rows,
      action: 'SKIPPED',
      existing: stored[0] ?? null,
      categoryKey,
      categoryName,
      categoryId: categoriesByKey.get(categoryKey)?.[0]?.id ?? null,
      price: (values.price?.value as number | undefined) ?? 0,
      description: (values.description?.value as string | undefined) ?? null,
      channels: values.channels ? sortChannels(values.channels.value as ProductChannel[]) : null,
      status: (values.status?.value as 'ACTIVE' | 'INACTIVE' | undefined) ?? null,
      lines,
      isTracked: lines.length > 0,
      recipeChanged: false,
      channelsChanged: false,
    });
  }

  let activeCount = activeProducts;
  const limit = entitlements.limits.products;
  for (const menu of menus) {
    if (badMenus.has(menu.key)) continue;
    const firstRow = menu.rows[0]!.row;
    const existing = menu.existing;
    if (!existing) {
      menu.action = 'NEW';
      menu.recipeChanged = menu.lines.length > 0;
      menu.channelsChanged = true;
      if (menu.status === 'INACTIVE') warn(firstRow, menu.name, 'Menu baru disimpan berstatus Nonaktif.');
    } else {
      const storedQty = new Map(existing.recipeItems.map((item) => [item.ingredientId, Number(item.quantity)]));
      menu.recipeChanged =
        storedQty.size !== menu.lines.length ||
        menu.lines.some((line) => {
          const id = ingredients.get(line.ingredientKey)?.existing?.id;
          const qty = id ? storedQty.get(id) : undefined;
          return qty === undefined || !sameAmount(qty, line.quantity);
        });
      // Menu lama tanpa resep di data dan di berkas: status lacak stok dibiarkan.
      if (menu.lines.length === 0 && existing.recipeItems.length === 0) menu.isTracked = existing.isTracked;
      const storedChannels = sortChannels(existing.channels.filter((c) => c.isPublished).map((c) => c.channel));
      menu.channelsChanged = menu.channels !== null && menu.channels.join('|') !== storedChannels.join('|');
      const changed =
        existing.name !== menu.name ||
        existing.categoryId !== menu.categoryId ||
        Number(existing.price) !== menu.price ||
        (menu.description !== null && menu.description !== existing.description) ||
        (menu.status !== null && (menu.status === 'ACTIVE') !== existing.isActive) ||
        menu.isTracked !== existing.isTracked ||
        menu.recipeChanged ||
        menu.channelsChanged;
      menu.action = changed ? 'UPDATE' : 'UNCHANGED';
      if (menu.lines.length === 0 && existing.recipeItems.length > 0) {
        warn(firstRow, menu.name, `Resep ${existing.recipeItems.length} bahan akan dihapus; menu tidak lagi memotong stok.`);
      }
      if (menu.status === 'INACTIVE' && existing.isActive) warn(firstRow, menu.name, 'Menu akan dinonaktifkan.');
    }
    const activates = existing ? menu.status === 'ACTIVE' && !existing.isActive : menu.status !== 'INACTIVE';
    if (activates && limit !== null) {
      if (activeCount + 1 > limit) {
        error(menu.key, firstRow, menu.name, `Menu aktif melewati batas paket (${limit} menu). Nonaktifkan menu lain atau naikkan paket.`);
        menu.action = 'SKIPPED';
      } else {
        activeCount += 1;
      }
    }
  }

  // Bahan hanya dihitung bila dipakai sedikitnya satu menu yang akan disimpan.
  const okMenus = new Map(menus.filter((menu) => menu.action !== 'SKIPPED').map((menu) => [menu.key, menu]));
  let newIngredients = 0;
  const ingredientChanges: ProductImportResult['ingredientChanges'] = [];
  const priceUpdates: ProductImportPlan['priceUpdates'] = [];
  const hppAffected = new Set<string>();
  for (const plan of ingredients.values()) {
    const uses = plan.uses.filter((use) => okMenus.has(use.menuKey));
    const firstUse = uses[0];
    if (plan.error || !firstUse) continue;
    if (!plan.existing) {
      newIngredients += 1;
      if (plan.cost === 0) warn(firstUse.row, firstUse.menuName, `Harga bahan ${plan.name} 0. HPP menu yang memakainya Rp 0.`);
      continue;
    }
    const oldCost = Number(plan.existing.costPerBaseUnit);
    if (plan.cost === null || sameAmount(plan.cost, oldCost)) continue;
    if (!input.updateIngredientPrices) {
      warn(firstUse.row, firstUse.menuName, `Harga ${plan.existing.name} di berkas (${rupiah(plan.cost)}) berbeda dengan yang tersimpan (${rupiah(oldCost)}). Harga di berkas tidak dipakai.`);
      continue;
    }
    if (plan.cost === 0) warn(firstUse.row, firstUse.menuName, `Harga bahan ${plan.existing.name} 0. HPP menu yang memakainya Rp 0.`);
    const affected = new Set(plan.existing.recipeItems.map((item) => `p:${item.productId}`));
    for (const use of uses) {
      const menu = okMenus.get(use.menuKey)!;
      affected.add(menu.existing ? `p:${menu.existing.id}` : `n:${menu.key}`);
    }
    affected.forEach((id) => hppAffected.add(id));
    ingredientChanges.push({ name: plan.existing.name, oldCost, newCost: plan.cost, menus: affected.size });
    priceUpdates.push({ ingredient: plan.existing, newCost: plan.cost, rows: uses.map((use) => use.row) });
  }

  const count = (action: ProductImportAction) => menus.filter((menu) => menu.action === action).length;
  const menuList = [
    ...menus.map((menu) => ({ name: menu.name, action: menu.action, rows: menu.rows.map((row) => row.row) })),
    ...orphanMenus,
  ];
  const removals = planRemovals(input.replaceAll, products, input.rows.map((row) => row.menuName), issues);
  issues.sort((a, b) => a.row - b.row);

  return {
    menus,
    removals,
    ingredients,
    priceUpdates,
    result: {
      summary: {
        newMenus: count('NEW'),
        updatedMenus: count('UPDATE'),
        unchangedMenus: count('UNCHANGED'),
        skippedMenus: count('SKIPPED') + orphanMenus.length,
        newIngredients,
        ingredientPriceChanges: ingredientChanges.length,
        hppAffectedMenus: hppAffected.size,
        ...(input.replaceAll ? { removedMenus: removals.length } : {}),
      },
      menus: menuList,
      issues,
      ingredientChanges,
      ...(input.replaceAll ? { removedNames: removedNames(removals) } : {}),
    },
  };
}

/** Titik suntik galat untuk uji "gagal di tengah". shortcut: hanya dipakai tes, hapus bila ada cara suntik lain. */
export const productImportHooks: { beforeStep: (step: 'recipe' | 'channels' | 'basic', menuName: string) => Promise<void> } = {
  beforeStep: async () => {},
};

function failureMessage(error: unknown): string {
  if (error instanceof AppError) return error.message;
  if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
    return 'Nama menu, kategori, atau bahan ini baru saja dipakai penyimpanan lain. Pilih berkas yang sama untuk diperiksa lagi.';
  }
  return 'Menu ini gagal disimpan karena gangguan server. Tidak ada yang berubah untuk menu ini. Coba lagi.';
}

/** Menyimpan hasil pemeriksaan: harga bahan lama (bila dicentang), lalu per menu satu transaksi. */
export async function saveProductImport(
  store: { id: string; tenantId: string },
  plan: ProductImportPlan,
  actor: AuditActor,
  updateIngredientPrices: boolean,
  log: { error: (obj: unknown, msg: string) => void },
): Promise<NonNullable<ProductImportResult['saved']>> {
  const costActor = { staffId: actor.id ?? null, name: actor.name };
  const failed: NonNullable<ProductImportResult['saved']>['failed'] = [];
  let priceChanges = 0;

  for (const update of plan.priceUpdates) {
    try {
      const changed = await prisma.$transaction(async (tx) => {
        await lockIngredients(tx, [update.ingredient.id]);
        const current = await tx.ingredient.findFirst({
          where: { id: update.ingredient.id, storeId: store.id },
          select: { id: true, name: true, costPerBaseUnit: true },
        });
        if (!current) throw conflict(`Bahan ${update.ingredient.name} tidak ditemukan lagi.`);
        const oldCost = Number(current.costPerBaseUnit);
        if (sameAmount(oldCost, update.newCost)) return false;
        await writeIngredientCost({
          client: tx,
          ingredient: { id: current.id, tenantId: store.tenantId, storeId: store.id, name: current.name },
          oldCost,
          newCost: update.newCost,
          source: SOURCE,
          reason: REASON,
          actor: costActor,
        });
        return true;
      });
      if (changed) priceChanges += 1;
    } catch (error) {
      log.error({ err: error }, 'impor menu: gagal memperbarui harga bahan');
      failed.push({ menuName: `Bahan ${update.ingredient.name}`, rows: update.rows, message: failureMessage(error) });
    }
  }

  const categoryIds = new Map<string, string>();
  const ingredientIds = new Map<string, string>();
  let savedMenus = 0;
  let savedIngredients = 0;
  let newMenus = 0;

  for (const menu of plan.menus) {
    if (menu.action !== 'NEW' && menu.action !== 'UPDATE') continue;
    try {
      const outcome = await withTenantLimitLock(store.tenantId, async (tx) => {
        const audit = (action: string, entityType: string, entityId: string) =>
          tx.auditLog.create({
            data: {
              tenantId: store.tenantId,
              storeId: store.id,
              actorStaffId: actor.id ?? null,
              actorName: actor.name,
              action,
              entityType,
              entityId,
              metadata: { source: SOURCE },
            },
          });

        let categoryId = menu.categoryId ?? categoryIds.get(menu.categoryKey) ?? null;
        let createdCategory: string | null = null;
        if (!categoryId) {
          const found = await tx.category.findFirst({ where: { storeId: store.id, name: menu.categoryName }, select: { id: true } });
          categoryId = found?.id ?? (await tx.category.create({ data: { tenantId: store.tenantId, storeId: store.id, name: menu.categoryName } })).id;
          createdCategory = categoryId;
        }

        const createdIngredients: [string, string][] = [];
        const recipe: { ingredientId: string; quantity: number }[] = [];
        for (const line of menu.lines) {
          const ingredient = plan.ingredients.get(line.ingredientKey)!;
          let ingredientId = ingredient.existing?.id ?? ingredientIds.get(line.ingredientKey) ?? null;
          if (!ingredientId) {
            const found = await tx.ingredient.findFirst({
              where: { storeId: store.id, name: ingredient.name },
              select: { id: true, baseUnit: true, isActive: true },
            });
            if (found && (!found.isActive || found.baseUnit.toLowerCase() !== ingredient.unit)) {
              throw conflict(`Bahan ${ingredient.name} baru saja dibuat pengguna lain dengan satuan berbeda atau nonaktif. Pilih berkas yang sama untuk diperiksa lagi.`);
            }
            if (found) {
              ingredientId = found.id;
            } else {
              const created = await createIngredientWithCost({
                client: tx,
                costPerBaseUnit: ingredient.cost ?? 0,
                data: {
                  tenantId: store.tenantId,
                  storeId: store.id,
                  name: ingredient.name,
                  baseUnit: ingredient.unit!,
                  minStock: 0,
                  currentStock: 0,
                  reservedStock: 0,
                  isActive: true,
                },
                source: SOURCE,
                reason: REASON,
                actor: costActor,
              });
              await audit(`Bahan baru ${created.name} ditambahkan`, 'ingredient', created.id);
              ingredientId = created.id;
            }
            createdIngredients.push([line.ingredientKey, ingredientId]);
          }
          recipe.push({ ingredientId, quantity: line.quantity });
        }

        const existing = menu.existing;
        let productId: string;
        if (!existing) {
          if (menu.status !== 'INACTIVE') await assertUsageLimitTx(tx, store.tenantId, 'products', 1, 'create');
          const taken = await tx.product.findFirst({ where: { storeId: store.id, name: menu.name }, select: { id: true } });
          if (taken) throw conflict(`Menu ${menu.name} baru saja dibuat pengguna lain. Pilih berkas yang sama untuk diperiksa lagi.`);
          productId = (
            await tx.product.create({
              data: {
                tenantId: store.tenantId,
                storeId: store.id,
                categoryId,
                name: menu.name,
                description: menu.description ?? '',
                price: menu.price,
                isTracked: menu.isTracked,
                isActive: menu.status !== 'INACTIVE',
              },
            })
          ).id;
        } else {
          if (menu.status === 'ACTIVE' && !existing.isActive) {
            await assertUsageLimitTx(tx, store.tenantId, 'products', 1, 'reactivate');
          }
          productId = existing.id;
          await tx.product.update({
            where: { id: existing.id },
            data: {
              name: menu.name,
              categoryId,
              price: menu.price,
              isTracked: menu.isTracked,
              ...(menu.description !== null ? { description: menu.description } : {}),
              ...(menu.status !== null ? { isActive: menu.status === 'ACTIVE' } : {}),
            },
          });
        }

        await productImportHooks.beforeStep('recipe', menu.name);
        if (menu.recipeChanged) {
          await tx.recipeItem.deleteMany({ where: { productId } });
          if (recipe.length > 0) {
            await tx.recipeItem.createMany({
              data: recipe.map((item) => ({ tenantId: store.tenantId, productId, ...item })),
            });
          }
        }

        await productImportHooks.beforeStep('channels', menu.name);
        if (menu.channelsChanged) {
          const published = menu.channels ?? [...PRODUCT_CHANNELS];
          for (const channel of PRODUCT_CHANNELS) {
            await tx.productChannelPublication.upsert({
              where: { productId_channel: { productId, channel } },
              update: { tenantId: store.tenantId, isPublished: published.includes(channel) },
              create: { tenantId: store.tenantId, productId, channel, isPublished: published.includes(channel) },
            });
          }
        }

        await audit(existing ? `Produk ${menu.name} diubah` : `Produk ${menu.name} ditambahkan`, 'product', productId);
        return { createdCategory, createdIngredients };
      });

      // Dicatat setelah commit agar ulangan transaksi (P2034) atau rollback tidak meninggalkan id palsu.
      if (outcome.createdCategory) categoryIds.set(menu.categoryKey, outcome.createdCategory);
      for (const [key, id] of outcome.createdIngredients) ingredientIds.set(key, id);
      savedIngredients += outcome.createdIngredients.length;
      savedMenus += 1;
      if (!menu.existing) newMenus += 1;
    } catch (error) {
      if (!(error instanceof AppError) && !(error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002')) {
        log.error({ err: error }, 'impor menu: gagal menyimpan menu');
      }
      failed.push({ menuName: menu.name, rows: menu.rows.map((row) => row.row), message: failureMessage(error) });
    }
  }

  const removed = await removeMenus(store, plan.removals, actor, log, failed);
  if (savedMenus > 0 || priceChanges > 0 || removed > 0) {
    await writeAudit(
      // Outlet yang diubah impor, bukan outlet asal staf.
      { ...actor, storeId: store.id },
      `Impor menu CSV: ${newMenus} menu baru, ${savedMenus - newMenus} diubah, ${savedIngredients} bahan baru${removed > 0 ? `, ${removed} dihapus` : ''}`,
      'product_import',
      undefined,
      {
        newMenus,
        updatedMenus: savedMenus - newMenus,
        newIngredients: savedIngredients,
        ingredientPriceChanges: priceChanges,
        updateIngredientPrices,
        removed,
        failed: failed.length,
      },
    );
  }

  return { menus: savedMenus, ingredients: savedIngredients, failed, ...(plan.removals.length > 0 ? { removed } : {}) };
}

/** Semua menu outlet aktif (termasuk nonaktif), satu baris per bahan resep, tanpa batas halaman. */
export async function exportProducts(storeId: string): Promise<ProductExportRow[]> {
  const products = await prisma.product.findMany({
    where: { storeId },
    orderBy: [{ name: 'asc' }, { id: 'asc' }],
    select: {
      name: true,
      price: true,
      description: true,
      isActive: true,
      category: { select: { name: true } },
      channels: { select: { channel: true, isPublished: true } },
      recipeItems: {
        orderBy: [{ createdAt: 'asc' }, { ingredient: { name: 'asc' } }],
        select: { quantity: true, ingredient: { select: { name: true, baseUnit: true, costPerBaseUnit: true } } },
      },
    },
  });

  return products.flatMap((product): ProductExportRow[] => {
    const menu = {
      menuName: product.name,
      category: product.category.name,
      price: Number(product.price),
      description: product.description,
      channels: sortChannels(product.channels.filter((c) => c.isPublished).map((c) => c.channel)),
      isActive: product.isActive,
    };
    if (product.recipeItems.length === 0) {
      return [{ ...menu, ingredientName: null, quantity: null, unit: null, ingredientCost: null }];
    }
    return product.recipeItems.map((item) => ({
      ...menu,
      ingredientName: item.ingredient.name,
      quantity: Number(item.quantity),
      unit: item.ingredient.baseUnit,
      ingredientCost: Number(item.ingredient.costPerBaseUnit),
    }));
  });
}

// ---------------------------------------------------------------------------
// Basic (P-008): satu baris per menu, HPP manual dan stok jual, tanpa bahan/resep/kanal.

type BasicStoredProduct = Prisma.ProductGetPayload<{
  select: {
    id: true;
    name: true;
    categoryId: true;
    price: true;
    costPrice: true;
    stockQty: true;
    description: true;
    isActive: true;
    updatedAt: true;
  };
}>;

interface BasicMenuPlan {
  key: string;
  row: ProductImportBasicRow;
  action: ProductImportAction;
  existing: BasicStoredProduct | null;
  categoryKey: string;
  categoryId: string | null;
  /** Nilai yang ditulis; null = tidak diubah (menu lama) atau kosong (menu baru). */
  costPrice: number | null;
  stockQty: number | null;
}

export interface ProductImportBasicPlan {
  result: ProductImportBasicResult;
  removals: MenuRemoval[];
  menus: BasicMenuPlan[];
}

const qty = (value: number | null) => (value === null ? 'kosong' : value.toLocaleString('id-ID'));

/** Satu-satunya pemeriksa impor Basic: dipakai pratinjau dan simpan. Hanya membaca data outlet aktif. */
export async function checkProductImportBasic(
  store: { id: string; tenantId: string },
  input: ProductImportBasicParsed,
): Promise<ProductImportBasicPlan> {
  const [products, categories, entitlements, activeProducts] = await Promise.all([
    prisma.product.findMany({
      where: { storeId: store.id },
      select: {
        id: true,
        name: true,
        categoryId: true,
        price: true,
        costPrice: true,
        stockQty: true,
        description: true,
        isActive: true,
        updatedAt: true,
      },
    }),
    prisma.category.findMany({ where: { storeId: store.id }, select: { id: true, name: true } }),
    getEntitlements(store.tenantId),
    prisma.product.count({ where: { tenantId: store.tenantId, isActive: true } }),
  ]);
  const productsByKey = groupBy(products, (product) => normalizeName(product.name));
  const categoriesByKey = groupBy(categories, (category) => normalizeName(category.name));

  const issues: ProductImportIssue[] = [];
  const badMenus = new Set<string>();
  const error = (menuKey: string, row: number, menuName: string, message: string) => {
    badMenus.add(menuKey);
    issues.push({ row, menuName, level: 'ERROR', message: `Baris ${row}, ${menuName}: ${message}` });
  };
  const warn = (row: number, menuName: string, message: string) =>
    issues.push({ row, menuName, level: 'WARNING', message: `Baris ${row}, ${menuName}: ${message}` });

  const groups = groupBy(input.rows, (row) => normalizeName(row.menuName));
  const orphanMenus: ProductImportBasicResult['menus'] = [];
  for (const rowError of input.rowErrors) {
    const key = normalizeName(rowError.menuName);
    badMenus.add(key);
    issues.push({ row: rowError.row, menuName: rowError.menuName, level: 'ERROR', message: rowError.message });
    if (key && !groups.has(key)) {
      const orphan = orphanMenus.find((menu) => normalizeName(menu.name) === key);
      if (orphan) orphan.rows.push(rowError.row);
      else orphanMenus.push({ name: rowError.menuName, action: 'SKIPPED', rows: [rowError.row], price: null, costPrice: null, stockQty: null });
    }
  }

  const menus: BasicMenuPlan[] = [];
  const resultMenus: ProductImportBasicResult['menus'] = [];
  for (const [key, rows] of groups) {
    if (rows.length > 1) {
      const list = rows.map((r) => r.row).join(', ');
      for (const r of rows) error(key, r.row, r.menuName, `Nama menu sama dengan baris lain (baris ${list}). Satu menu cukup satu baris.`);
    }
    // Baris kedua dst. hanya dilaporkan sebagai ganda; menu memakai baris pertama dan tetap dilewati.
    const row = rows[0]!;
    const { menuName: name, row: r } = row;
    if (row.category === null) error(key, r, name, 'Kategori wajib diisi.');
    else if (row.category.length > 40) error(key, r, name, 'Kategori maksimal 40 huruf.');
    if (row.price === null) error(key, r, name, 'Harga jual wajib diisi.');

    const stored = productsByKey.get(key) ?? [];
    if (stored.length > 1) error(key, r, name, `Ada dua menu tersimpan bernama ${name}. Ubah salah satu di Produk.`);
    const existing = stored[0] ?? null;

    let stockQty = row.stockQty;
    if (!existing) {
      if (stockQty === null) error(key, r, name, 'Stok wajib diisi untuk menu baru.');
      else if (stockQty < 0) error(key, r, name, 'Stok tidak boleh negatif.');
    } else if (stockQty !== null && stockQty === existing.stockQty) {
      stockQty = null; // sama dengan tersimpan (termasuk minus) = tidak berubah
    } else if (stockQty !== null && stockQty < 0) {
      error(key, r, name, 'Stok tidak boleh negatif.');
    }
    const costPrice = existing && row.costPrice === existing.costPrice ? null : row.costPrice;

    const categoryKey = normalizeName(row.category ?? '');
    menus.push({
      key,
      row,
      action: 'SKIPPED',
      existing,
      categoryKey,
      categoryId: categoriesByKey.get(categoryKey)?.[0]?.id ?? null,
      costPrice,
      stockQty,
    });
  }

  let activeCount = activeProducts;
  const limit = entitlements.limits.products;
  for (const menu of menus) {
    const { row, existing } = menu;
    const view: ProductImportBasicResult['menus'][number] = {
      name: row.menuName,
      action: 'SKIPPED',
      rows: (groups.get(menu.key) ?? []).map((r) => r.row),
      price: null,
      costPrice: null,
      stockQty: null,
    };
    resultMenus.push(view);
    if (badMenus.has(menu.key)) continue;
    const price = row.price!;
    const warnCost = () => {
      if (menu.costPrice === 0) warn(row.row, row.menuName, 'HPP Rp 0: laba menu ini sama dengan harga jual.');
      else if (menu.costPrice !== null && menu.costPrice > price) warn(row.row, row.menuName, 'HPP lebih besar dari harga jual, menu ini merugi.');
    };

    if (!existing) {
      menu.action = 'NEW';
      if (menu.costPrice === null) warn(row.row, row.menuName, 'HPP kosong: laba menu ini dihitung sama dengan harga jual (modal Rp 0).');
      warnCost();
      if (menu.stockQty === 0) warn(row.row, row.menuName, 'Stok 0: menu tampil habis di kasir.');
      if (row.status === 'INACTIVE') warn(row.row, row.menuName, 'Menu baru disimpan berstatus Nonaktif.');
    } else {
      const storedPrice = Number(existing.price);
      const changed =
        existing.name !== row.menuName ||
        existing.categoryId !== menu.categoryId ||
        storedPrice !== price ||
        menu.costPrice !== null ||
        menu.stockQty !== null ||
        (row.description !== null && row.description !== existing.description) ||
        (row.status !== null && (row.status === 'ACTIVE') !== existing.isActive);
      menu.action = changed ? 'UPDATE' : 'UNCHANGED';
      if (storedPrice !== price) view.price = { old: storedPrice, new: price };
      if (menu.costPrice !== null) {
        view.costPrice = { old: existing.costPrice, new: menu.costPrice };
        warnCost();
      }
      if (menu.stockQty !== null) {
        view.stockQty = { old: existing.stockQty, new: menu.stockQty };
        warn(row.row, row.menuName, `Stok akan diganti: ${qty(existing.stockQty)} menjadi ${qty(menu.stockQty)}.`);
        if (input.fileLastModified !== null && input.fileLastModified < existing.updatedAt.getTime()) {
          warn(row.row, row.menuName, 'Berkas disimpan sebelum menu ini terakhir berubah; stok mungkin sudah berubah karena penjualan.');
        }
      }
      if (row.status === 'INACTIVE' && existing.isActive) warn(row.row, row.menuName, 'Menu akan dinonaktifkan.');
    }
    const activates = existing ? row.status === 'ACTIVE' && !existing.isActive : row.status !== 'INACTIVE';
    if (activates && limit !== null) {
      if (activeCount + 1 > limit) {
        error(menu.key, row.row, row.menuName, `Menu aktif melewati batas paket (${limit} menu). Nonaktifkan menu lain atau naikkan paket.`);
        menu.action = 'SKIPPED';
      } else {
        activeCount += 1;
      }
    }
    view.action = menu.action;
  }

  const count = (action: ProductImportAction) => menus.filter((menu) => menu.action === action).length;
  const saving = menus.filter((menu) => menu.action === 'NEW' || menu.action === 'UPDATE');
  const removals = planRemovals(input.replaceAll, products, input.rows.map((row) => row.menuName), issues);
  issues.sort((a, b) => a.row - b.row);
  return {
    menus,
    removals,
    result: {
      summary: {
        newMenus: count('NEW'),
        updatedMenus: count('UPDATE'),
        unchangedMenus: count('UNCHANGED'),
        skippedMenus: count('SKIPPED') + orphanMenus.length,
        stockChanges: saving.filter((menu) => menu.existing && menu.stockQty !== null).length,
        hppChanges: saving.filter((menu) => menu.existing && menu.costPrice !== null).length,
        newMenusOutOfStock: saving.filter((menu) => !menu.existing && menu.stockQty === 0).length,
        ...(input.replaceAll ? { removedMenus: removals.length } : {}),
      },
      menus: [...resultMenus, ...orphanMenus],
      issues,
      ...(input.replaceAll ? { removedNames: removedNames(removals) } : {}),
    },
  };
}

/** Menyimpan hasil pemeriksaan Basic: per menu satu transaksi (kategori baru + menu + audit menu). */
export async function saveProductImportBasic(
  store: { id: string; tenantId: string },
  plan: ProductImportBasicPlan,
  actor: AuditActor,
  log: { error: (obj: unknown, msg: string) => void },
): Promise<NonNullable<ProductImportBasicResult['saved']>> {
  const failed: NonNullable<ProductImportBasicResult['saved']>['failed'] = [];
  const categoryIds = new Map<string, string>();
  let newMenus = 0;
  let updatedMenus = 0;
  let stockChanges = 0;

  for (const menu of plan.menus) {
    if (menu.action !== 'NEW' && menu.action !== 'UPDATE') continue;
    const { row, existing } = menu;
    try {
      const outcome = await withTenantLimitLock(store.tenantId, async (tx) => {
        let categoryId = menu.categoryId ?? categoryIds.get(menu.categoryKey) ?? null;
        let createdCategory: string | null = null;
        if (!categoryId) {
          const found = await tx.category.findFirst({ where: { storeId: store.id, name: row.category! }, select: { id: true } });
          categoryId = found?.id ?? (await tx.category.create({ data: { tenantId: store.tenantId, storeId: store.id, name: row.category! } })).id;
          createdCategory = categoryId;
        }

        let productId: string;
        let action: string;
        let stock: { old: number | null; new: number } | null = null;
        if (!existing) {
          if (row.status !== 'INACTIVE') await assertUsageLimitTx(tx, store.tenantId, 'products', 1, 'create');
          const taken = await tx.product.findFirst({ where: { storeId: store.id, name: row.menuName }, select: { id: true } });
          if (taken) throw conflict(`Menu ${row.menuName} baru saja dibuat pengguna lain. Pilih berkas yang sama untuk diperiksa lagi.`);
          productId = (
            await tx.product.create({
              data: {
                tenantId: store.tenantId,
                storeId: store.id,
                categoryId,
                name: row.menuName,
                description: row.description ?? '',
                price: row.price!,
                isTracked: false,
                costPrice: menu.costPrice,
                stockQty: menu.stockQty,
                isActive: row.status !== 'INACTIVE',
                channels: {
                  create: PRODUCT_CHANNELS.map((channel) => ({ tenantId: store.tenantId, channel, isPublished: true })),
                },
              },
            })
          ).id;
          action = `Produk ${row.menuName} ditambahkan, stok awal ${qty(menu.stockQty)}`;
        } else {
          const current = await tx.product.findFirst({ where: { id: existing.id, storeId: store.id }, select: { isActive: true, stockQty: true } });
          if (!current) throw conflict(`Menu ${existing.name} baru saja dihapus pengguna lain. Pilih berkas yang sama untuk diperiksa lagi.`);
          if (row.status === 'ACTIVE' && !current.isActive) {
            await assertUsageLimitTx(tx, store.tenantId, 'products', 1, 'reactivate');
          }
          productId = existing.id;
          await tx.product.update({
            where: { id: existing.id },
            data: {
              name: row.menuName,
              categoryId,
              price: row.price!,
              ...(menu.costPrice !== null ? { costPrice: menu.costPrice } : {}),
              ...(menu.stockQty !== null ? { stockQty: menu.stockQty } : {}),
              ...(row.description !== null ? { description: row.description } : {}),
              ...(row.status !== null ? { isActive: row.status === 'ACTIVE' } : {}),
            },
          });
          // Stok lama dibaca di dalam transaksi: Basic tidak punya riwayat gerakan stok, audit ini satu-satunya jejak.
          if (menu.stockQty !== null) stock = { old: current.stockQty, new: menu.stockQty };
          action = stock
            ? `Produk ${row.menuName} diubah, stok ${qty(stock.old)} menjadi ${qty(stock.new)}`
            : `Produk ${row.menuName} diubah`;
        }

        await productImportHooks.beforeStep('basic', row.menuName);
        await tx.auditLog.create({
          data: {
            tenantId: store.tenantId,
            storeId: store.id,
            actorStaffId: actor.id ?? null,
            actorName: actor.name,
            action,
            entityType: 'product',
            entityId: productId,
            metadata: existing
              ? { source: SOURCE, ...(stock ? { stockOld: stock.old, stockNew: stock.new } : {}) }
              : { source: SOURCE, stockInitial: menu.stockQty },
          },
        });
        return { createdCategory, stockChanged: stock !== null };
      });

      // Dicatat setelah commit agar ulangan transaksi (P2034) atau rollback tidak meninggalkan id palsu.
      if (outcome.createdCategory) categoryIds.set(menu.categoryKey, outcome.createdCategory);
      if (outcome.stockChanged) stockChanges += 1;
      if (existing) updatedMenus += 1;
      else newMenus += 1;
    } catch (error) {
      if (!(error instanceof AppError) && !(error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002')) {
        log.error({ err: error }, 'impor menu Basic: gagal menyimpan menu');
      }
      failed.push({ menuName: row.menuName, rows: [row.row], message: failureMessage(error) });
    }
  }

  const removed = await removeMenus(store, plan.removals, actor, log, failed);
  if (newMenus + updatedMenus + removed > 0) {
    await writeAudit(
      { ...actor, storeId: store.id },
      `Impor menu CSV: ${newMenus} menu baru, ${updatedMenus} diubah, ${stockChanges} stok berubah${removed > 0 ? `, ${removed} dihapus` : ''}`,
      'product_import',
      undefined,
      {
        newMenus,
        updatedMenus,
        stockChanges,
        removed,
        skipped: plan.result.summary.skippedMenus,
        failed: failed.length,
      },
    );
  }
  return { menus: newMenus + updatedMenus, failed, ...(plan.removals.length > 0 ? { removed } : {}) };
}

/** Semua menu outlet aktif (termasuk nonaktif), satu baris per menu, tanpa batas halaman. */
export async function exportProductsBasic(storeId: string): Promise<ProductBasicExportRow[]> {
  const products = await prisma.product.findMany({
    where: { storeId },
    orderBy: [{ name: 'asc' }, { id: 'asc' }],
    select: {
      name: true,
      price: true,
      costPrice: true,
      stockQty: true,
      description: true,
      isActive: true,
      category: { select: { name: true } },
    },
  });
  return products.map((product) => ({
    menuName: product.name,
    category: product.category.name,
    price: Number(product.price),
    costPrice: product.costPrice,
    stockQty: product.stockQty,
    description: product.description,
    isActive: product.isActive,
  }));
}
