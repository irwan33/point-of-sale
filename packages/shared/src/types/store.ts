import type { PaymentMethod } from '../constants/order';
import type {
  PaperWidth,
  QrPaymentMode,
  TableArea,
  TaxName,
  TimezoneCode,
} from '../constants/settings';

export interface StoreHourValue {
  dayOfWeek: number;
  isOpen: boolean;
  openTime: string;
  closeTime: string;
}

export interface HolidayValue {
  date: string;
  note: string;
}

export interface StoreSettingsValue {
  taxName: TaxName;
  taxRate: number;
  serviceRate: number;
  rounding: number;
  reservationMinutes: number;
  qrPaymentMode: QrPaymentMode;
  autoConfirmQr: boolean;
  maxPendingPerTable: number;
  etaStepMinutes: number;
  showEta: boolean;
  soundOnNewOrder: boolean;
  webEnabled: boolean;
  qrEnabled: boolean;
  hoursEnabled: boolean;
  outletClosed: boolean;
  paymentMethods: Record<PaymentMethod, boolean>;
}

export interface ReceiptSettingsValue {
  header: string;
  footer: string;
  showLogo: boolean;
  showAddress: boolean;
  showPhone: boolean;
  paperWidth: PaperWidth;
}

export interface StoreProfileValue {
  name: string;
  slug: string;
  tagline: string;
  address: string;
  city: string;
  phone: string;
  email: string;
  timezone: TimezoneCode;
  logoUrl: string | null;
}

export interface TableValue {
  id: string;
  name: string;
  area: TableArea;
  isActive: boolean;
}

export interface StoreOperatingStatus {
  isOpen: boolean;
  todayCloseTime: string | null;
  nextOpeningText: string | null;
}
