export const INVOICE_STATUSES = [
  'UNPAID',
  'PENDING_VERIFICATION',
  'PAID',
  'OVERDUE',
  'CANCELLED',
] as const;

export type InvoiceStatus = (typeof INVOICE_STATUSES)[number];

export const INVOICE_STATUS_LABELS: Record<InvoiceStatus, string> = {
  UNPAID: 'Belum dibayar',
  PENDING_VERIFICATION: 'Menunggu verifikasi',
  PAID: 'Lunas',
  OVERDUE: 'Jatuh tempo',
  CANCELLED: 'Dibatalkan',
};

export const OPEN_INVOICE_STATUSES: readonly InvoiceStatus[] = [
  'UNPAID',
  'PENDING_VERIFICATION',
  'OVERDUE',
];

export const SUBSCRIPTION_PAYMENT_METHODS = ['MANUAL_TRANSFER', 'MIDTRANS', 'XENDIT'] as const;

export type SubscriptionPaymentMethod = (typeof SUBSCRIPTION_PAYMENT_METHODS)[number];

export const SUBSCRIPTION_PAYMENT_METHOD_LABELS: Record<SubscriptionPaymentMethod, string> = {
  MANUAL_TRANSFER: 'Transfer manual',
  MIDTRANS: 'Midtrans',
  XENDIT: 'Xendit',
};

export const NOTIFICATION_TYPES = [
  'BILLING_REMINDER',
  'INVOICE_PAID',
  'INVOICE_REJECTED',
  'SUBSCRIPTION_OVERDUE',
  'SUBSCRIPTION_SUSPENDED',
  'SUBSCRIPTION_TERMINATED',
  'GENERAL',
] as const;

export type NotificationType = (typeof NOTIFICATION_TYPES)[number];

export const NOTIFICATION_TYPE_LABELS: Record<NotificationType, string> = {
  BILLING_REMINDER: 'Pengingat tagihan',
  INVOICE_PAID: 'Pembayaran diterima',
  INVOICE_REJECTED: 'Bukti pembayaran ditolak',
  SUBSCRIPTION_OVERDUE: 'Langganan jatuh tempo',
  SUBSCRIPTION_SUSPENDED: 'Langganan ditangguhkan',
  SUBSCRIPTION_TERMINATED: 'Langganan berhenti',
  GENERAL: 'Informasi',
};

export const INVOICE_REMINDER_DAYS = 3;
export const SUBSCRIPTION_GRACE_DAYS = 7;
export const SUBSCRIPTION_SUSPENSION_DAYS = 30;
export const SUBSCRIPTION_RETENTION_DAYS = 60;

export const INVOICE_PROOF_MAX_BYTES = 5 * 1024 * 1024;

export const INVOICE_PROOF_MIME_TYPES = ['image/jpeg', 'image/png', 'application/pdf'] as const;

export type InvoiceProofMimeType = (typeof INVOICE_PROOF_MIME_TYPES)[number];

export const INVOICE_PROOF_EXTENSIONS: Record<InvoiceProofMimeType, string> = {
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'application/pdf': 'pdf',
};

export const UNIQUE_CODE_MIN = 100;
export const UNIQUE_CODE_MAX = 999;
