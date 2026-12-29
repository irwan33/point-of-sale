export const ORDER_TYPES = ['DINE_IN', 'TAKEAWAY', 'LANGSUNG', 'ONLINE', 'DELIVERY'] as const;

export type OrderType = (typeof ORDER_TYPES)[number];

export const ORDER_TYPE_LABELS: Record<OrderType, string> = {
  DINE_IN: 'Dine-in',
  TAKEAWAY: 'Takeaway',
  LANGSUNG: 'Langsung',
  ONLINE: 'Online Food',
  DELIVERY: 'Delivery',
};

export const ONLINE_PLATFORMS = ['GOFOOD', 'GRABFOOD', 'SHOPEEFOOD'] as const;

export type OnlinePlatform = (typeof ONLINE_PLATFORMS)[number];

export const ONLINE_PLATFORM_LABELS: Record<OnlinePlatform, string> = {
  GOFOOD: 'GoFood',
  GRABFOOD: 'GrabFood',
  SHOPEEFOOD: 'ShopeeFood',
};

export const ORDER_STATUSES = [
  'PENDING_CONFIRMATION',
  'CONFIRMED',
  'PREPARING',
  'READY',
  'COMPLETED',
  'CANCELLED',
] as const;

export type OrderStatus = (typeof ORDER_STATUSES)[number];

export const ORDER_STATUS_LABELS: Record<OrderStatus, string> = {
  PENDING_CONFIRMATION: 'Menunggu konfirmasi',
  CONFIRMED: 'Dikonfirmasi',
  PREPARING: 'Diproses',
  READY: 'Siap',
  COMPLETED: 'Selesai',
  CANCELLED: 'Dibatalkan',
};

export const PAYMENT_STATUSES = ['UNPAID', 'PENDING', 'PAID', 'FAILED', 'REFUNDED'] as const;

export type PaymentStatus = (typeof PAYMENT_STATUSES)[number];

export const PAYMENT_STATUS_LABELS: Record<PaymentStatus, string> = {
  UNPAID: 'Belum dibayar',
  PENDING: 'Menunggu bayar',
  PAID: 'Lunas',
  FAILED: 'Gagal',
  REFUNDED: 'Dikembalikan',
};

export const PAYMENT_METHODS = ['CASH', 'QRIS', 'CARD', 'UNPAID', 'COMPLIMENT'] as const;

export type PaymentMethod = (typeof PAYMENT_METHODS)[number];

export const PAYMENT_METHOD_LABELS: Record<PaymentMethod, string> = {
  CASH: 'Tunai',
  QRIS: 'QRIS',
  CARD: 'Kartu',
  UNPAID: 'Belum dibayar',
  COMPLIMENT: 'Komplimen',
};

export const TERMINAL_ORDER_STATUSES = ['COMPLETED', 'CANCELLED'] as const;

export type TerminalOrderStatus = (typeof TERMINAL_ORDER_STATUSES)[number];

export const ACTIVE_ORDER_STATUSES = [
  'PENDING_CONFIRMATION',
  'CONFIRMED',
  'PREPARING',
  'READY',
] as const;

export type ActiveOrderStatus = (typeof ACTIVE_ORDER_STATUSES)[number];

export const ORDER_STATUS_TRANSITIONS: Record<OrderStatus, readonly OrderStatus[]> = {
  PENDING_CONFIRMATION: ['CONFIRMED', 'CANCELLED'],
  CONFIRMED: ['PREPARING', 'CANCELLED'],
  PREPARING: ['READY', 'CANCELLED'],
  READY: ['COMPLETED', 'CANCELLED'],
  COMPLETED: [],
  CANCELLED: [],
};

export const NEXT_ORDER_STATUS: Partial<Record<OrderStatus, OrderStatus>> = {
  PENDING_CONFIRMATION: 'CONFIRMED',
  CONFIRMED: 'PREPARING',
  PREPARING: 'READY',
  READY: 'COMPLETED',
};

export const NEXT_ORDER_STATUS_LABELS: Partial<Record<OrderStatus, string>> = {
  PENDING_CONFIRMATION: 'Konfirmasi',
  CONFIRMED: 'Mulai proses',
  PREPARING: 'Tandai siap',
  READY: 'Selesaikan',
};

export const ORDER_PAYMENT_PENDING_STATUSES: readonly PaymentStatus[] = ['UNPAID', 'PENDING'];
