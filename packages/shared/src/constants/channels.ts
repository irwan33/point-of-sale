export const ORDER_CHANNELS = ['POS', 'TABLE_QR', 'WEBSITE'] as const;

export type OrderChannel = (typeof ORDER_CHANNELS)[number];

export const ORDER_CHANNEL_LABELS: Record<OrderChannel, string> = {
  POS: 'Kasir',
  TABLE_QR: 'QR meja',
  WEBSITE: 'Website',
};

export const ORDER_NUMBER_PREFIXES: Record<OrderChannel, string> = {
  POS: 'POS-',
  TABLE_QR: 'QR-',
  WEBSITE: 'WEB-',
};

export const PRODUCT_CHANNELS = ['POS', 'QR', 'WEB'] as const;

export type ProductChannel = (typeof PRODUCT_CHANNELS)[number];

export const PRODUCT_CHANNEL_LABELS: Record<ProductChannel, string> = {
  POS: 'Kasir',
  QR: 'QR meja',
  WEB: 'Website',
};

export const ORDER_TO_PRODUCT_CHANNEL: Record<OrderChannel, ProductChannel> = {
  POS: 'POS',
  TABLE_QR: 'QR',
  WEBSITE: 'WEB',
};

export const CHANNEL_SYNC_STATUSES = ['OK', 'FAIL'] as const;

export type ChannelSyncStatus = (typeof CHANNEL_SYNC_STATUSES)[number];

export const CHANNEL_SYNC_STATUS_LABELS: Record<ChannelSyncStatus, string> = {
  OK: 'Tersinkron',
  FAIL: 'Gagal',
};
