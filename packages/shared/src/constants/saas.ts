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

export const PLAN_CODES = ['USAHA', 'STARTER', 'GROWTH', 'PRO'] as const;

export type PlanCode = (typeof PLAN_CODES)[number];

export const FEATURE_CODES = ['hpp', 'qr', 'kds', 'web', 'crm', 'exp'] as const;

export type FeatureCode = (typeof FEATURE_CODES)[number];

export const FEATURE_LABELS: Record<FeatureCode, string> = {
  hpp: 'Resep & HPP',
  qr: 'QR meja',
  kds: 'Layar dapur (KDS)',
  web: 'Pesanan website',
  crm: 'Data pelanggan (CRM)',
  exp: 'Ekspor laporan',
};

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
] as const;

export type ReservedTenantSlug = (typeof RESERVED_TENANT_SLUGS)[number];
