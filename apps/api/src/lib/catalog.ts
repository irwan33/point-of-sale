import {
  LOW_STOCK_THRESHOLD,
  computeCapacity,
  computeHpp,
  computeIngredientNeeds,
  findLimitingIngredient,
  type ProductChannel,
  type ProductModifierGroup,
} from '@pos/shared';

import type { ProductWithRelations } from './query-types';
import { numberValue } from './serialization';

export type ProductStockStatus = 'AVAILABLE' | 'LOW' | 'OUT' | 'SETUP';

export interface ProductRecipeLine {
  ingredientId: string;
  ingredientName: string;
  baseUnit: string;
  quantity: number;
  costPerUnit: number;
  available: number;
}

export interface ProductModifierView {
  id: string;
  name: string;
  price: number;
  isActive: boolean;
  groupId: string | null;
  sortOrder: number;
  effects: Array<{
    id: string;
    mode: 'ADD' | 'REPLACE';
    quantity: number;
    ingredientId: string;
    ingredientName: string;
    replacesIngredientId: string | null;
    replacesIngredientName: string | null;
  }>;
}

export interface ProductMetrics {
  recipe: ProductRecipeLine[];
  modifiers: ProductModifierView[];
  modifierGroups: ProductModifierGroup[];
  /** Nama grup wajib pertama yang pilihan aktifnya kurang dari minimal (atau grupnya nonaktif); null = lengkap. */
  incompleteModifierGroup: string | null;
  channels: Record<ProductChannel, boolean>;
  capacity: number | null;
  hpp: number | null;
  marginPercent: number | null;
  stockStatus: ProductStockStatus;
  limitingIngredient: {
    ingredientId: string;
    ingredientName: string;
    baseUnit: string;
    available: number;
    requiredPerUnit: number;
    capacity: number;
  } | null;
}

type LinkedModifier = ProductWithRelations['productModifiers'][number]['modifier'];
type LinkedGroup = NonNullable<LinkedModifier['group']>;

/**
 * Grup yang berlaku untuk produk, dihitung dari modifier yang tertaut ke produk itu (P-010).
 * `groups`: grup aktif yang punya minimal satu pilihan aktif tertaut; aturan min/maks hanya untuk grup ini.
 * `incomplete`: grup wajib (minimal >= 1) yang nonaktif atau pilihan aktif tertautnya kurang dari minimal.
 * Pilihan di grup nonaktif tidak bisa dipilih.
 */
export function resolveProductModifierGroups(modifiers: readonly LinkedModifier[]): {
  groups: Array<LinkedGroup & { activeIds: Set<string> }>;
  incomplete: LinkedGroup | null;
} {
  const byId = new Map<string, LinkedGroup & { activeIds: Set<string> }>();
  for (const modifier of modifiers) {
    if (!modifier.group) continue;
    const entry = byId.get(modifier.group.id) ?? { ...modifier.group, activeIds: new Set<string>() };
    if (modifier.isActive) entry.activeIds.add(modifier.id);
    byId.set(entry.id, entry);
  }
  const all = [...byId.values()].sort((a, b) => a.sortOrder - b.sortOrder || a.name.localeCompare(b.name));
  return {
    groups: all.filter((group) => group.isActive && group.activeIds.size > 0),
    incomplete:
      all.find((group) => group.minSelect >= 1 && (!group.isActive || group.activeIds.size < group.minSelect)) ??
      null,
  };
}

/** Modifier yang boleh dipilih: aktif dan (tanpa grup atau grupnya aktif). */
export function isModifierSelectable(modifier: LinkedModifier): boolean {
  return modifier.isActive && (!modifier.group || modifier.group.isActive);
}

function toProductChannels(product: ProductWithRelations): Record<ProductChannel, boolean> {
  const channels: Record<ProductChannel, boolean> = {
    POS: false,
    QR: false,
    WEB: false,
  };

  for (const channel of product.channels) {
    channels[channel.channel] = channel.isPublished;
  }

  return channels;
}

export function computeProductMetrics(product: ProductWithRelations): ProductMetrics {
  const recipe: ProductRecipeLine[] = product.recipeItems.map((item) => ({
    ingredientId: item.ingredientId,
    ingredientName: item.ingredient.name,
    baseUnit: item.ingredient.baseUnit,
    quantity: numberValue(item.quantity),
    costPerUnit: numberValue(item.ingredient.costPerBaseUnit),
    available: Math.max(
      0,
      numberValue(item.ingredient.currentStock) - numberValue(item.ingredient.reservedStock),
    ),
  }));

  const needs = computeIngredientNeeds(
    recipe.map((item) => ({
      ingredientId: item.ingredientId,
      quantity: item.quantity,
    })),
  );

  const available = Object.fromEntries(recipe.map((item) => [item.ingredientId, item.available]));
  const costs = Object.fromEntries(recipe.map((item) => [item.ingredientId, item.costPerUnit]));

  const capacity = !product.isTracked
    ? null
    : recipe.length === 0
      ? 0
      : computeCapacity(needs, available);
  const hpp = product.isTracked ? computeHpp(needs, costs) : null;
  const price = numberValue(product.price);
  const marginPercent = hpp !== null && price > 0 ? Math.round((1 - hpp / price) * 100) : null;

  let stockStatus: ProductStockStatus = 'AVAILABLE';
  if (product.isTracked) {
    if (recipe.length === 0) {
      stockStatus = 'SETUP';
    } else if (capacity !== null && capacity <= 0) {
      stockStatus = 'OUT';
    } else if (capacity !== null && capacity <= LOW_STOCK_THRESHOLD) {
      stockStatus = 'LOW';
    }
  }

  const limiting = findLimitingIngredient(needs, available);
  const limitingRecipe = limiting
    ? recipe.find((item) => item.ingredientId === limiting.ingredientId)
    : undefined;

  const linked = product.productModifiers.map(({ modifier }) => modifier);
  const resolved = resolveProductModifierGroups(linked);

  return {
    recipe,
    modifierGroups: resolved.groups.map((group) => ({
      id: group.id,
      name: group.name,
      minSelect: group.minSelect,
      maxSelect: group.maxSelect,
      sortOrder: group.sortOrder,
    })),
    incompleteModifierGroup: resolved.incomplete?.name ?? null,
    // Urut sortOrder (sort stabil: data lama dengan sortOrder 0 tetap berurutan seperti sebelumnya).
    modifiers: [...linked].sort((a, b) => a.sortOrder - b.sortOrder).map((modifier) => ({
      id: modifier.id,
      name: modifier.name,
      price: numberValue(modifier.price),
      isActive: modifier.isActive,
      groupId: modifier.groupId,
      sortOrder: modifier.sortOrder,
      effects: modifier.effects.map((effect) => ({
        id: effect.id,
        mode: effect.mode,
        quantity: numberValue(effect.quantity),
        ingredientId: effect.ingredientId,
        ingredientName: effect.ingredient.name,
        replacesIngredientId: effect.replacesIngredientId,
        replacesIngredientName: effect.replacesIngredient?.name ?? null,
      })),
    })),
    channels: toProductChannels(product),
    capacity,
    hpp,
    marginPercent,
    stockStatus,
    limitingIngredient:
      limiting && limitingRecipe
        ? {
            ingredientId: limiting.ingredientId,
            ingredientName: limitingRecipe.ingredientName,
            baseUnit: limitingRecipe.baseUnit,
            available: limitingRecipe.available,
            requiredPerUnit: limiting.requiredPerUnit,
            capacity: limiting.capacity,
          }
        : null,
  };
}

export function serializeProduct(product: ProductWithRelations) {
  const metrics = computeProductMetrics(product);

  return {
    id: product.id,
    name: product.name,
    description: product.description,
    category: {
      id: product.category.id,
      name: product.category.name,
      sortOrder: product.category.sortOrder,
    },
    extraCategoryIds: product.extraCategories.map((item) => item.categoryId),
    extraCategories: product.extraCategories.map((item) => ({ id: item.category.id, name: item.category.name, sortOrder: item.category.sortOrder })),
    price: numberValue(product.price),
    imageUrl: product.imageUrl,
    isTracked: product.isTracked,
    isActive: product.isActive,
    costPrice: product.costPrice,
    stockQty: product.stockQty,
    publishedChannels: metrics.channels,
    recipe: metrics.recipe,
    modifiers: metrics.modifiers,
    modifierGroups: metrics.modifierGroups,
    modifiersIncomplete: metrics.incompleteModifierGroup !== null,
    incompleteModifierGroup: metrics.incompleteModifierGroup,
    hpp: metrics.hpp,
    marginPercent: metrics.marginPercent,
    capacity: metrics.capacity,
    stockStatus: metrics.stockStatus,
    limitingIngredient: metrics.limitingIngredient,
    createdAt: product.createdAt.toISOString(),
    updatedAt: product.updatedAt.toISOString(),
  };
}

/**
 * Produk sesuai paket. Tanpa Inventori (BASIC): tanpa resep, bahan, modifier, dan stok; HPP = cost_price.
 * Dengan Inventori: cost_price hanya cadangan HPP untuk produk tanpa resep; tanpa fitur modifier, modifier disembunyikan.
 */
/** Status stok dari QTY jual produk (paket tanpa Inventori): kosong atau 0 = habis. */
export function qtyStockStatus(stockQty: number | null): ProductStockStatus {
  if (stockQty === null || stockQty <= 0) return 'OUT';
  return stockQty <= LOW_STOCK_THRESHOLD ? 'LOW' : 'AVAILABLE';
}

const noModifiers = {
  modifiers: [],
  modifierGroups: [],
  modifiersIncomplete: false,
  incompleteModifierGroup: null,
} as const;

export function serializeProductForPlan(
  product: ProductWithRelations,
  features: { inv: boolean; mod: boolean },
) {
  const base = serializeProduct(product);
  const manual = (hpp: number | null) => ({
    hpp,
    marginPercent: hpp !== null && base.price > 0 ? Math.round((1 - hpp / base.price) * 100) : null,
  });
  if (!features.inv) {
    return {
      ...base,
      isTracked: false,
      recipe: [],
      ...noModifiers,
      capacity: product.stockQty ?? 0,
      stockStatus: qtyStockStatus(product.stockQty),
      limitingIngredient: null,
      ...manual(product.costPrice),
    };
  }
  const withCost = base.recipe.length === 0 && product.costPrice !== null ? { ...base, ...manual(product.costPrice) } : base;
  return features.mod ? withCost : { ...withCost, ...noModifiers };
}

export function serializeProductPublic(product: ProductWithRelations, features: { inv: boolean; mod: boolean }) {
  const full = computeProductMetrics(product);
  // Tanpa fitur modifier (Basic): modifiers [] seperti katalog staf.
  const computed = features.mod ? full : { ...full, modifiers: [], modifierGroups: [], incompleteModifierGroup: null };
  const metrics = features.inv
    ? computed
    : { ...computed, stockStatus: qtyStockStatus(product.stockQty), capacity: product.stockQty ?? 0 };
  const inStock = features.inv ? !product.isTracked || metrics.stockStatus !== 'OUT' : metrics.stockStatus !== 'OUT';
  // Grup wajib belum lengkap = tidak bisa dijual (server menolak pesanannya).
  const available = inStock && metrics.incompleteModifierGroup === null;
  const activeGroupIds = new Set(
    product.productModifiers.flatMap(({ modifier }) => (modifier.group?.isActive ? [modifier.group.id] : [])),
  );

  return {
    id: product.id,
    name: product.name,
    description: product.description,
    category: {
      id: product.category.id,
      name: product.category.name,
    },
    price: numberValue(product.price),
    imageUrl: product.imageUrl,
    stockStatus: metrics.stockStatus,
    available,
    capacity: metrics.capacity,
    // Pilihan di grup nonaktif disembunyikan seperti modifier nonaktif.
    modifiers: metrics.modifiers
      .filter((modifier) => modifier.isActive && (modifier.groupId === null || activeGroupIds.has(modifier.groupId)))
      .map((modifier) => ({
        id: modifier.id,
        name: modifier.name,
        price: modifier.price,
        groupId: modifier.groupId,
        sortOrder: modifier.sortOrder,
        effects: modifier.effects.map((effect) => ({
          mode: effect.mode,
          ingredientId: effect.ingredientId,
          quantity: effect.quantity,
          replacesIngredientId: effect.replacesIngredientId,
        })),
      })),
    modifierGroups: metrics.modifierGroups,
    // Publik: cukup tanda; nama grup wajib yang nonaktif tidak perlu terlihat pelanggan.
    modifiersIncomplete: metrics.incompleteModifierGroup !== null,
  };
}

export function whyProductNotReady(product: ProductWithRelations): string {
  const metrics = computeProductMetrics(product);

  if (metrics.stockStatus === 'SETUP') {
    return 'Resep belum lengkap.';
  }

  if (metrics.stockStatus === 'OUT' && metrics.limitingIngredient) {
    const limiting = metrics.limitingIngredient;
    return `Bahan pembatas: ${limiting.ingredientName} (tersedia ${limiting.available} ${limiting.baseUnit}, butuh ${limiting.requiredPerUnit}).`;
  }

  if (metrics.stockStatus === 'LOW' && metrics.limitingIngredient) {
    const limiting = metrics.limitingIngredient;
    return `Kapasitas ${metrics.capacity ?? 0} porsi, dibatasi ${limiting.ingredientName}.`;
  }

  return '';
}
