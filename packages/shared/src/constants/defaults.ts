import type {
  ReceiptSettingsValue,
  StoreHourValue,
  StoreProfileValue,
  StoreSettingsValue,
} from '../types/store';

export const DEFAULT_STORE_PROFILE: StoreProfileValue = {
  name: 'Kopi Sore',
  slug: 'kopisore',
  tagline: 'Kopi dan pastry harian',
  address: 'Jl. Kemang Raya No. 12',
  city: 'Jakarta Selatan',
  phone: '021 5551 2345',
  email: 'halo@kopisore.id',
  timezone: 'WIB',
  logoUrl: null,
};

export const DEFAULT_STORE_HOURS: readonly StoreHourValue[] = [
  { dayOfWeek: 0, isOpen: true, openTime: '08:00', closeTime: '22:00' },
  { dayOfWeek: 1, isOpen: true, openTime: '08:00', closeTime: '22:00' },
  { dayOfWeek: 2, isOpen: true, openTime: '08:00', closeTime: '22:00' },
  { dayOfWeek: 3, isOpen: true, openTime: '08:00', closeTime: '22:00' },
  { dayOfWeek: 4, isOpen: true, openTime: '08:00', closeTime: '23:00' },
  { dayOfWeek: 5, isOpen: true, openTime: '08:00', closeTime: '23:00' },
  { dayOfWeek: 6, isOpen: true, openTime: '08:00', closeTime: '23:00' },
];

export const DEFAULT_STORE_SETTINGS: StoreSettingsValue = {
  taxName: 'Pajak',
  taxRate: 0,
  serviceRate: 0,
  rounding: 0,
  reservationMinutes: 2,
  qrPaymentMode: 'BOTH',
  autoConfirmQr: false,
  maxPendingPerTable: 3,
  etaStepMinutes: 2,
  showEta: true,
  soundOnNewOrder: false,
  webEnabled: true,
  qrEnabled: true,
  hoursEnabled: false,
  outletClosed: false,
  paymentMethods: {
    CASH: true,
    QRIS: true,
    CARD: true,
    UNPAID: true,
    COMPLIMENT: false,
  },
};

export const DEFAULT_RECEIPT_SETTINGS: ReceiptSettingsValue = {
  header: '',
  footer: 'Terima kasih sudah berkunjung',
  showLogo: true,
  showAddress: true,
  showPhone: true,
  paperWidth: '80',
};
