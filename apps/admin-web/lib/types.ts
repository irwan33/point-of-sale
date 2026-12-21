import type {
  AdminInvoiceDetail,
  AdminInvoiceListItem,
  AdminSession,
  BankAccountDto,
  Entitlements,
  InvoiceSummary,
  PlanSummary,
  TenantNotificationDto,
  TenantStatus,
  TenantSummary,
} from '@pos/shared';

export type {
  AdminInvoiceDetail,
  AdminInvoiceListItem,
  AdminSession,
  BankAccountDto,
  Entitlements,
  InvoiceSummary,
  PlanSummary,
  TenantNotificationDto,
  TenantStatus,
  TenantSummary,
};

export type AdminUser = AdminSession['admin'];

export interface AdminDashboard {
  generatedAt: string;
  totalTenants: number;
  mrr: number;
  byStatus: Record<TenantStatus, number>;
  churnThisMonth: number;
  planDistribution: Array<{ name: string; count: number }>;
  attention: Array<{
    id: string;
    name: string;
    status: TenantStatus;
    plan: string | null;
    endsAt: string | null;
  }>;
  recentAudit: Array<{
    id: string;
    actorName: string;
    action: string;
    createdAt: string;
  }>;
}

export interface TenantDetailResponse {
  tenant: TenantSummary;
  entitlements: Entitlements;
  addons: { qr: boolean };
  contact: { email: string | null; address: string | null };
}
