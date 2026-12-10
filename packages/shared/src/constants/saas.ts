export const TENANT_STATUSES = ['TRIAL', 'ACTIVE', 'OVERDUE', 'SUSPENDED', 'TERMINATED'] as const;

export type TenantStatus = (typeof TENANT_STATUSES)[number];

export const TENANT_STATUS_LABELS: Record<TenantStatus, string> = {
  TRIAL: 'Trial',
  ACTIVE: 'Aktif',
  OVERDUE: 'Jatuh tempo',
  SUSPENDED: 'Ditangguhkan',
  TERMINATED: 'Berhenti',
};

export const ADMIN_ROLES = ['ADMIN', 'FINANCE', 'SUPPORT'] as const;

export type AdminRole = (typeof ADMIN_ROLES)[number];

export const ADMIN_ROLE_LABELS: Record<AdminRole, string> = {
  ADMIN: 'Admin',
  FINANCE: 'Finance',
  SUPPORT: 'Support',
};

export const PLAN_CODES = ['BASIC', 'USAHA'] as const;

export type PlanCode = (typeof PLAN_CODES)[number];

/** Kode fitur paket. Kode setelah `exp` ditambahkan 2026-12-04 (K2) untuk mengunci modul yang tidak ada di BASIC. */
export const FEATURE_CODES = ['hpp', 'qr', 'kds', 'web', 'crm', 'exp', 'inv', 'mod', 'bal', 'cash', 'close', 'buy', 'asset', 'loan', 'equity', 'audit', 'multi', 'backup'] as const;

export type FeatureCode = (typeof FEATURE_CODES)[number];

/** Sumber tunggal nama dan deskripsi fitur (dipakai seed, landing, dan dashboard). */
export const FEATURE_CATALOG = [
  { code: 'hpp', name: 'Resep & HPP', description: 'Resep, HPP, margin, dan kapasitas.' },
  { code: 'qr', name: 'QR meja', description: 'Pemesanan pelanggan lewat QR meja.' },
  { code: 'kds', name: 'Layar dapur (KDS)', description: 'Antrean pesanan dapur.' },
  { code: 'web', name: 'Pesanan website', description: 'Pemesanan online lewat website.' },
  { code: 'crm', name: 'Data pelanggan (CRM)', description: 'Data pelanggan dan riwayat pesanan.' },
  { code: 'exp', name: 'Ekspor laporan', description: 'Ekspor data dan laporan.' },
  { code: 'inv', name: 'Inventori & stok', description: 'Bahan baku, stok masuk, opname, dan riwayat stok.' },
  { code: 'mod', name: 'Modifier menu', description: 'Pilihan tambahan dan pengganti pada menu.' },
  { code: 'bal', name: 'Neraca', description: 'Laporan posisi keuangan dan saldo kas.' },
  { code: 'cash', name: 'Hitung kas', description: 'Hitung kas fisik dan penyesuaian selisih.' },
  { code: 'close', name: 'Tutup periode', description: 'Mengunci transaksi bulan yang sudah ditutup.' },
  { code: 'buy', name: 'Pembelian & supplier', description: 'Pembelian, utang, dan pembayaran supplier.' },
  { code: 'asset', name: 'Aset tetap', description: 'Aset tetap dan penyusutan.' },
  { code: 'loan', name: 'Pinjaman', description: 'Pinjaman, angsuran, dan bunga.' },
  { code: 'equity', name: 'Modal pemilik', description: 'Setoran modal dan prive.' },
  { code: 'audit', name: 'Jejak audit', description: 'Riwayat perubahan data oleh staf.' },
  { code: 'multi', name: 'Multi-usaha', description: 'Omset semua usaha dan tambah usaha.' },
  { code: 'backup', name: 'Ekspor lengkap', description: 'Ekspor seluruh data usaha (JSON).' },
] as const satisfies ReadonlyArray<{ code: FeatureCode; name: string; description: string }>;

export const FEATURE_LABELS = Object.fromEntries(
  FEATURE_CATALOG.map((feature) => [feature.code, feature.name]),
) as Record<FeatureCode, string>;

export const TENANT_LIMIT_RESOURCES = ['outlets', 'staff', 'products'] as const;

export type TenantLimitResource = (typeof TENANT_LIMIT_RESOURCES)[number];

export const TENANT_LIMIT_LABELS: Record<TenantLimitResource, string> = {
  outlets: 'Outlet',
  staff: 'Staf',
  products: 'Produk',
};

export const RESERVED_TENANT_SLUGS = [
  'admin',
  'www',
  'api',
  'app',
  'pos',
  'dashboard',
  'mail',
  'support',
  'help',
  'docs',
  'status',
  'billing',
  'auth',
  'login',
  'signup',
  'static',
  'assets',
  'cdn',
  'media',
  'files',
  'qr',
  'm',
  'order',
  'sitemap',
  'robots',
  'ftp',
  'ns1',
  'ns2',
  'localhost',
  // Subdomain layanan cPanel menimpa wildcard *.<domain>, jadi tidak boleh dipakai toko.
  'internal',
  'webmail',
  'cpanel',
  'whm',
  'webdisk',
  'autodiscover',
  'autoconfig',
  'cpcalendars',
  'cpcontacts',
  'smtp',
  'imap',
  'pop',
  'ns3',
  'ns4',
] as const;

export type ReservedTenantSlug = (typeof RESERVED_TENANT_SLUGS)[number];
