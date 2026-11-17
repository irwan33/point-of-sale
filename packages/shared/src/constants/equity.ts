export const OWNER_EQUITY_TYPES = [
  'SETORAN_TUNAI',
  'SETORAN_PERSEDIAAN_AWAL',
  'SETORAN_ASET',
  'PRIVE',
] as const;

export type OwnerEquityType = (typeof OWNER_EQUITY_TYPES)[number];

export const OWNER_EQUITY_TYPE_LABELS: Record<OwnerEquityType, string> = {
  SETORAN_TUNAI: 'Setoran tunai',
  SETORAN_PERSEDIAAN_AWAL: 'Setoran persediaan awal',
  SETORAN_ASET: 'Setoran aset',
  PRIVE: 'Prive',
};

export const OWNER_EQUITY_PAYMENT_METHODS = ['CASH', 'TRANSFER', 'LAINNYA'] as const;

export type OwnerEquityPaymentMethod = (typeof OWNER_EQUITY_PAYMENT_METHODS)[number];

export const OWNER_EQUITY_PAYMENT_METHOD_LABELS: Record<OwnerEquityPaymentMethod, string> = {
  CASH: 'Tunai',
  TRANSFER: 'Transfer',
  LAINNYA: 'Lainnya',
};
