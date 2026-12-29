export const STAFF_ROLES = ['OWNER', 'MANAGER', 'CASHIER', 'KITCHEN'] as const;

export type StaffRole = (typeof STAFF_ROLES)[number];

export const STAFF_TABS = [
  'home',
  'pos',
  'orders',
  'kds',
  'inv',
  'prod',
  'tables',
  'web',
  'rep',
  'bill',
  'fin',
  'set',
] as const;

export type StaffTab = (typeof STAFF_TABS)[number];

export const STAFF_TAB_LABELS: Record<StaffTab, string> = {
  home: 'Beranda',
  pos: 'Kasir',
  orders: 'Pesanan',
  kds: 'Dapur',
  inv: 'Inventory',
  prod: 'Produk & HPP',
  tables: 'Meja & QR',
  web: 'Website',
  rep: 'Laporan',
  bill: 'Tagihan',
  fin: 'Finance',
  set: 'Pengaturan',
};

export const STAFF_ROLE_LABELS: Record<StaffRole, string> = {
  OWNER: 'Pemilik',
  MANAGER: 'Manajer',
  CASHIER: 'Kasir',
  KITCHEN: 'Dapur',
};

export const STAFF_ROLE_DESCRIPTIONS: Record<StaffRole, string> = {
  OWNER: 'Semua pengaturan, laporan, dan stok',
  MANAGER: 'Stok, resep, publikasi, pembatalan, refund',
  CASHIER: 'Membuat order, menerima pembayaran, mengubah status',
  KITCHEN: 'Mengubah status persiapan',
};

export const STAFF_ROLE_TABS: Record<StaffRole, readonly StaffTab[] | null> = {
  OWNER: null,
  MANAGER: null,
  CASHIER: ['pos', 'orders', 'kds', 'tables', 'rep'],
  KITCHEN: ['kds', 'orders'],
};

export const STAFF_ROLE_HOME: Record<StaffRole, StaffTab> = {
  OWNER: 'home',
  MANAGER: 'home',
  CASHIER: 'pos',
  KITCHEN: 'kds',
};

export const STAFF_PERMISSIONS = {
  OWNER: [
    'manage_store',
    'manage_staff',
    'manage_settings',
    'manage_stock',
    'manage_products',
    'manage_tables',
    'manage_table_sessions',
    'manage_orders',
    'manage_payments',
    'manage_expenses',
    'manage_purchases',
    'manage_equity',
    'manage_fixed_assets',
    'manage_loans',
    'manage_cash_counts',
    'record_shipping_handover',
    'manage_period_close',
    'view_reports',
    'view_daily_closing',
    'toggle_outlet',
    'view_billing',
    'confirm_order',
    'advance_order',
    'cancel_order',
    'refund_order',
    'export_data',
    'reset_data',
  ],
  MANAGER: [
    'manage_store',
    'manage_settings',
    'manage_stock',
    'manage_products',
    'manage_tables',
    'manage_table_sessions',
    'manage_orders',
    'manage_payments',
    'manage_expenses',
    'manage_purchases',
    'manage_cash_counts',
    'record_shipping_handover',
    'view_reports',
    'view_daily_closing',
    'toggle_outlet',
    'confirm_order',
    'advance_order',
    'cancel_order',
    'refund_order',
  ],
  CASHIER: [
    'manage_orders',
    'manage_payments',
    'manage_table_sessions',
    'confirm_order',
    'advance_order',
    'view_daily_closing',
    'toggle_outlet',
    'cancel_order',
    'refund_order',
    'record_shipping_handover',
  ],
  KITCHEN: ['advance_order'],
} as const satisfies Record<StaffRole, readonly string[]>;

export type StaffPermission = (typeof STAFF_PERMISSIONS)[StaffRole][number];

export function roleCan(role: StaffRole, permission: StaffPermission): boolean {
  return (STAFF_PERMISSIONS[role] as readonly string[]).includes(permission);
}
