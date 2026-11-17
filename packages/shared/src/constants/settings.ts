export const TIMEZONE_CODES = ['WIB', 'WITA', 'WIT'] as const;

export type TimezoneCode = (typeof TIMEZONE_CODES)[number];

export const TIMEZONE_IANA: Record<TimezoneCode, string> = {
  WIB: 'Asia/Jakarta',
  WITA: 'Asia/Makassar',
  WIT: 'Asia/Jayapura',
};

export const TAX_NAMES = ['Pajak', 'PB1', 'PPN'] as const;

export type TaxName = (typeof TAX_NAMES)[number];

export const QR_PAYMENT_MODES = ['BOTH', 'CASHIER', 'NOW'] as const;

export type QrPaymentMode = (typeof QR_PAYMENT_MODES)[number];

export const QR_PAYMENT_MODE_LABELS: Record<QrPaymentMode, string> = {
  BOTH: 'Kasir atau online',
  CASHIER: 'Hanya di kasir',
  NOW: 'Hanya online',
};

export const ROUNDING_OPTIONS = [0, 100, 500, 1000] as const;

export type RoundingOption = (typeof ROUNDING_OPTIONS)[number];

export const ROUNDING_OPTION_LABELS: Record<RoundingOption, string> = {
  0: 'Tanpa pembulatan',
  100: 'Ke Rp100',
  500: 'Ke Rp500',
  1000: 'Ke Rp1.000',
};

export const PAPER_WIDTHS = ['58', '80'] as const;

export type PaperWidth = (typeof PAPER_WIDTHS)[number];

export const DAY_LABELS = ['Senin', 'Selasa', 'Rabu', 'Kamis', 'Jumat', 'Sabtu', 'Minggu'] as const;

export type DayLabel = (typeof DAY_LABELS)[number];

export const TABLE_AREAS = ['INDOOR', 'OUTDOOR'] as const;

export type TableArea = (typeof TABLE_AREAS)[number];

export const TABLE_AREA_LABELS: Record<TableArea, string> = {
  INDOOR: 'Indoor',
  OUTDOOR: 'Outdoor',
};

export const HOME_VIEWS = ['FOKUS', 'PAPAN', 'TAB', 'KLASIK'] as const;

export type HomeView = (typeof HOME_VIEWS)[number];

export const HOME_VIEW_LABELS: Record<HomeView, string> = {
  FOKUS: 'Fokus tugas',
  PAPAN: 'Papan antrean',
  TAB: 'Tab ringkas',
  KLASIK: 'Klasik',
};

export const STORE_MEMBER_PIN_LENGTH = 4;
