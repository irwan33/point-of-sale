export const STOCK_MOVEMENT_TYPES = [
  'OPENING',
  'OPENING_BALANCE',
  'PURCHASE',
  'CONSUMPTION',
  'WASTE',
  'ADJUSTMENT',
  'RESERVE',
  'RELEASE',
  'REVERSAL',
] as const;

export type StockMovementType = (typeof STOCK_MOVEMENT_TYPES)[number];

export const STOCK_MOVEMENT_TYPE_LABELS: Record<StockMovementType, string> = {
  OPENING: 'Saldo awal',
  OPENING_BALANCE: 'Saldo awal berbasis nilai',
  PURCHASE: 'Stok masuk',
  CONSUMPTION: 'Pemakaian pesanan',
  WASTE: 'Waste',
  ADJUSTMENT: 'Penyesuaian',
  RESERVE: 'Reservasi',
  RELEASE: 'Pelepasan reservasi',
  REVERSAL: 'Pengembalian',
};

export const PHYSICAL_STOCK_MOVEMENT_TYPES = [
  'OPENING',
  'OPENING_BALANCE',
  'PURCHASE',
  'CONSUMPTION',
  'WASTE',
  'ADJUSTMENT',
  'REVERSAL',
] as const;

export type PhysicalStockMovementType = (typeof PHYSICAL_STOCK_MOVEMENT_TYPES)[number];

export const RESERVATION_STOCK_MOVEMENT_TYPES = ['RESERVE', 'RELEASE'] as const;

export const MODIFIER_EFFECT_MODES = ['ADD', 'REPLACE'] as const;

export type ModifierEffectMode = (typeof MODIFIER_EFFECT_MODES)[number];

export const INGREDIENT_STATUSES = ['SAFE', 'LOW', 'OUT'] as const;

export type IngredientStatus = (typeof INGREDIENT_STATUSES)[number];

export const INGREDIENT_STATUS_LABELS: Record<IngredientStatus, string> = {
  SAFE: 'Aman',
  LOW: 'Menipis',
  OUT: 'Habis',
};

export const INGREDIENT_FILTER_STATUSES = ['ALL', 'SAFE', 'LOW', 'OUT'] as const;

export type IngredientFilterStatus = (typeof INGREDIENT_FILTER_STATUSES)[number];

export const WASTE_REASONS = ['Tumpah', 'Kedaluwarsa', 'Rusak', 'Lainnya'] as const;

export type WasteReason = (typeof WASTE_REASONS)[number];

export const CANCEL_REASONS = [
  'Pelanggan membatalkan',
  'Stok tidak cukup',
  'Kesalahan input',
  'Lainnya',
] as const;

export type CancelReason = (typeof CANCEL_REASONS)[number];

export const ORDER_INGREDIENT_STATUSES = ['RESERVED', 'CONSUMED', 'RELEASED'] as const;

export type OrderIngredientStatus = (typeof ORDER_INGREDIENT_STATUSES)[number];
