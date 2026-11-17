import type {
  AdminRole,
  FeatureCode,
  PlanCode,
  TenantLimitResource,
  TenantStatus,
} from '../constants/saas';

export interface PlanSummary {
  id: string;
  code: PlanCode;
  name: string;
  price: number;
  maxOutlets: number;
  maxStaff: number | null;
  maxProducts: number | null;
  isActive: boolean;
  sortOrder: number;
  features: FeatureCode[];
}

export interface TenantLimits {
  outlets: number;
  staff: number | null;
  products: number | null;
}

export interface TenantUsage {
  outlets: number;
  staff: number;
  products: number;
}

export interface Entitlements {
  tenantId: string;
  tenantName: string;
  tenantSlug: string;
  status: TenantStatus;
  plan: PlanSummary;
  features: Record<FeatureCode, boolean>;
  limits: TenantLimits;
  usage: TenantUsage;
  endsAt: string | null;
  graceEndsAt: string | null;
  suspendedAt: string | null;
  terminatedAt: string | null;
  deleteAfter: string | null;
}

export interface PlanLimitViolation {
  resource: TenantLimitResource;
  usage: number;
  limit: number | null;
}

export interface PlanLimitDetails {
  scope: 'tenant';
  action: 'create' | 'activate' | 'reactivate' | 'downgrade' | 'schedule_downgrade';
  resource: TenantLimitResource;
  usage: number;
  limit: number | null;
  targetPlan?: {
    code: string;
    name: string;
  };
  violations: PlanLimitViolation[];
}

export interface AdminSession {
  admin: {
    id: string;
    email: string;
    name: string;
    role: AdminRole;
  };
  accessToken: string;
  refreshToken: string;
}

export interface TenantSummary {
  id: string;
  name: string;
  slug: string;
  ownerName: string;
  status: TenantStatus;
  plan: PlanSummary;
  trialEndsAt: string | null;
  subscriptionEndsAt: string | null;
  suspendedAt: string | null;
  terminatedAt: string | null;
  deleteAfter: string | null;
  notes: string;
  subdomainUrl: string;
  ownerSetupPending: boolean;
  ownerSetupUrl?: string;
  usage: TenantUsage;
  createdAt: string;
  updatedAt: string;
}
