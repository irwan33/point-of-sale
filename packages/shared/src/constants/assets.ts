export const FIXED_ASSET_METHODS = ['GARIS_LURUS'] as const;
export type FixedAssetMethod = (typeof FIXED_ASSET_METHODS)[number];
export const FIXED_ASSET_METHOD_LABELS: Record<FixedAssetMethod, string> = {
  GARIS_LURUS: 'Garis lurus',
};

export const FIXED_ASSET_FUNDING_SOURCES = ['KAS', 'UTANG', 'SETORAN_PEMILIK'] as const;
export type FixedAssetFundingSource = (typeof FIXED_ASSET_FUNDING_SOURCES)[number];
export const FIXED_ASSET_FUNDING_SOURCE_LABELS: Record<FixedAssetFundingSource, string> = {
  KAS: 'Kas',
  UTANG: 'Utang',
  SETORAN_PEMILIK: 'Setoran pemilik',
};

export const FIXED_ASSET_STATUSES = ['ACTIVE', 'VOID'] as const;
export type FixedAssetStatus = (typeof FIXED_ASSET_STATUSES)[number];
export const FIXED_ASSET_STATUS_LABELS: Record<FixedAssetStatus, string> = {
  ACTIVE: 'Aktif',
  VOID: 'Void',
};

export const LOAN_STATUSES = ['ACTIVE', 'PAID', 'VOID'] as const;
export type LoanStatus = (typeof LOAN_STATUSES)[number];
export const LOAN_STATUS_LABELS: Record<LoanStatus, string> = {
  ACTIVE: 'Aktif',
  PAID: 'Lunas',
  VOID: 'Void',
};

export const LOAN_INSTALLMENT_METHODS = ['POKOK_TETAP', 'ANUITAS'] as const;
export type LoanInstallmentMethod = (typeof LOAN_INSTALLMENT_METHODS)[number];
export const LOAN_INSTALLMENT_METHOD_LABELS: Record<LoanInstallmentMethod, string> = {
  POKOK_TETAP: 'Pokok tetap',
  ANUITAS: 'Anuitas',
};

export const LOAN_INSTALLMENT_STATUSES = ['SCHEDULED', 'PAID', 'VOID'] as const;
export type LoanInstallmentStatus = (typeof LOAN_INSTALLMENT_STATUSES)[number];
export const LOAN_INSTALLMENT_STATUS_LABELS: Record<LoanInstallmentStatus, string> = {
  SCHEDULED: 'Terjadwal',
  PAID: 'Dibayar',
  VOID: 'Void',
};

export const CASH_COUNT_SOURCES = ['LACI_KASIR', 'REKENING_BANK', 'LAINNYA'] as const;
export type CashCountSource = (typeof CASH_COUNT_SOURCES)[number];
export const CASH_COUNT_SOURCE_LABELS: Record<CashCountSource, string> = {
  LACI_KASIR: 'Laci kasir',
  REKENING_BANK: 'Rekening bank',
  LAINNYA: 'Lainnya',
};
