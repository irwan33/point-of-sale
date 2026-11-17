export const PURCHASE_STATUSES = ['UNPAID', 'PARTIAL', 'PAID', 'VOID'] as const;

export type PurchaseStatus = (typeof PURCHASE_STATUSES)[number];

export const PURCHASE_STATUS_LABELS: Record<PurchaseStatus, string> = {
  UNPAID: 'Belum dibayar',
  PARTIAL: 'Dibayar sebagian',
  PAID: 'Lunas',
  VOID: 'Void',
};

export const PURCHASE_PAYMENT_METHODS = ['CASH', 'TRANSFER', 'LAINNYA'] as const;

export type PurchasePaymentMethod = (typeof PURCHASE_PAYMENT_METHODS)[number];

export const PURCHASE_PAYMENT_METHOD_LABELS: Record<PurchasePaymentMethod, string> = {
  CASH: 'Tunai',
  TRANSFER: 'Transfer',
  LAINNYA: 'Lainnya',
};
