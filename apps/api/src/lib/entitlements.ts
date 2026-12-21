import type { Prisma } from '@pos/db';
import {
  FEATURE_CODES,
  type Entitlements,
  type FeatureCode,
  planDisplayName,
  type PlanSummary,
  type TenantLimitResource,
  type TenantUsage,
} from '@pos/shared';

import {
  featureNotInPlan,
  notFound,
  planLimit,
  subscriptionRequired,
  subscriptionSuspended,
  subscriptionTerminated,
} from './errors';
import { prismaAdmin as prisma } from './prisma';

interface CacheEntry {
  value: Entitlements;
  expiresAt: number;
}

const CACHE_TTL_MS = 30_000;
const cache = new Map<string, CacheEntry>();

export function clearEntitlementsCache(tenantId?: string): void {
  if (tenantId) {
    cache.delete(tenantId);
    return;
  }

  cache.clear();
}

export async function getTenantUsage(tenantId: string): Promise<TenantUsage> {
  const [outlets, staff, products] = await Promise.all([
    prisma.store.count({ where: { tenantId, isActive: true } }),
    prisma.staff.count({ where: { tenantId, isActive: true } }),
    prisma.product.count({ where: { tenantId, isActive: true } }),
  ]);

  return { outlets, staff, products };
}

function planFeatures(plan: {
  features: Array<{ enabled: boolean; feature: { code: string } }>;
}): FeatureCode[] {
  return plan.features
    .filter((item) => item.enabled)
    .map((item) => item.feature.code)
    .filter((code): code is FeatureCode => (FEATURE_CODES as readonly string[]).includes(code));
}

export function toPlanSummary(plan: {
  id: string;
  code: string;
  name: string;
  price: unknown;
  maxOutlets: number;
  maxStaff: number | null;
  maxProducts: number | null;
  isActive: boolean;
  sortOrder: number;
  features: Array<{ enabled: boolean; feature: { code: string } }>;
}): PlanSummary {
  return {
    id: plan.id,
    code: plan.code as PlanSummary['code'],
    name: planDisplayName(plan.code, plan.name),
    price: Number(plan.price),
    maxOutlets: plan.maxOutlets,
    maxStaff: plan.maxStaff,
    maxProducts: plan.maxProducts,
    isActive: plan.isActive,
    sortOrder: plan.sortOrder,
    features: planFeatures(plan),
  };
}

type PlanLimits = { maxOutlets: number; maxStaff: number | null; maxProducts: number | null };

/** Batas paket trial (pendaftaran mandiri: Growth) hanya berlaku selama status TRIAL dan sebelum trialEndsAt. */
function limitPlanFor(
  tenant: { status: string; trialEndsAt: Date | null },
  subscription: { plan: PlanLimits; trialPlan: PlanLimits | null },
): PlanLimits {
  const trialActive = tenant.status === 'TRIAL' && tenant.trialEndsAt !== null && tenant.trialEndsAt > new Date();
  return (trialActive && subscription.trialPlan) || subscription.plan;
}

export async function getEntitlements(tenantId: string): Promise<Entitlements> {
  const cached = cache.get(tenantId);
  if (cached && cached.expiresAt > Date.now()) {
    return cached.value;
  }

  const tenant = await prisma.tenant.findUnique({
    where: { id: tenantId },
    include: {
      subscription: {
        include: {
          plan: {
            include: {
              features: {
                include: { feature: true },
              },
            },
          },
          trialPlan: { select: { maxOutlets: true, maxStaff: true, maxProducts: true } },
        },
      },
    },
  });

  if (!tenant) {
    throw notFound(`Tenant ${tenantId} tidak ditemukan.`);
  }

  if (!tenant.subscription) {
    throw subscriptionRequired();
  }

  const plan = tenant.subscription.plan;
  const limitPlan = limitPlanFor(tenant, tenant.subscription);
  const enabledFeatures = new Set(planFeatures(plan));
  if (tenant.qrAddon) enabledFeatures.add('qr');
  const features = Object.fromEntries(
    FEATURE_CODES.map((code) => [code, enabledFeatures.has(code)]),
  ) as Record<FeatureCode, boolean>;

  const usage = await getTenantUsage(tenant.id);
  const endsAt =
    tenant.status === 'TRIAL'
      ? tenant.trialEndsAt
      : (tenant.subscription.currentPeriodEnd ?? tenant.subscriptionEndsAt);
  const graceEndsAt =
    tenant.status === 'OVERDUE' && endsAt ? new Date(endsAt.getTime() + 7 * 86_400_000) : null;

  const value: Entitlements = {
    tenantId: tenant.id,
    tenantName: tenant.name,
    tenantSlug: tenant.slug,
    status: tenant.status,
    plan: toPlanSummary(plan),
    features,
    limits: {
      outlets: limitPlan.maxOutlets,
      staff: limitPlan.maxStaff,
      products: limitPlan.maxProducts,
    },
    usage,
    endsAt: endsAt?.toISOString() ?? null,
    graceEndsAt: graceEndsAt?.toISOString() ?? null,
    suspendedAt: tenant.suspendedAt?.toISOString() ?? null,
    terminatedAt: tenant.terminatedAt?.toISOString() ?? null,
    deleteAfter: tenant.deleteAfter?.toISOString() ?? null,
  };

  cache.set(tenantId, { value, expiresAt: Date.now() + CACHE_TTL_MS });
  return value;
}

export function assertFeature(entitlements: Entitlements, feature: FeatureCode): void {
  if (!entitlements.features[feature]) {
    throw featureNotInPlan(feature, {
      code: entitlements.plan.code,
      name: entitlements.plan.name,
    });
  }
}

export function assertTenantWritable(entitlements: Entitlements): void {
  if (entitlements.status === 'TERMINATED') {
    throw subscriptionTerminated({
      status: entitlements.status,
      terminatedAt: entitlements.terminatedAt,
      deleteAfter: entitlements.deleteAfter,
    });
  }

  if (entitlements.status === 'SUSPENDED') {
    throw subscriptionSuspended({
      status: entitlements.status,
      writeAllowed: false,
      graceEndsAt: entitlements.graceEndsAt,
      retentionEndsAt: entitlements.deleteAfter,
    });
  }
}

export function assertUsageLimit(
  entitlements: Entitlements,
  resource: TenantLimitResource,
  delta: number,
  action: 'create' | 'activate' | 'reactivate' | 'downgrade' | 'schedule_downgrade',
  targetPlan?: { code: string; name: string },
): void {
  const usage = entitlements.usage[resource];
  const limit = entitlements.limits[resource];

  if (limit !== null && usage + delta > limit) {
    throw planLimit({
      scope: 'tenant',
      action,
      resource,
      usage,
      limit,
      ...(targetPlan ? { targetPlan } : {}),
      violations: [{ resource, usage, limit }],
    });
  }
}

export function assertPlanDowngradeAllowed(
  entitlements: Entitlements,
  targetPlan: {
    code: string;
    name: string;
    maxOutlets: number;
    maxStaff: number | null;
    maxProducts: number | null;
  },
): void {
  const violations: Array<{
    resource: TenantLimitResource;
    usage: number;
    limit: number | null;
  }> = [];

  const checks: Array<[TenantLimitResource, number | null]> = [
    ['outlets', targetPlan.maxOutlets],
    ['staff', targetPlan.maxStaff],
    ['products', targetPlan.maxProducts],
  ];

  for (const [resource, limit] of checks) {
    const usage = entitlements.usage[resource];
    if (limit !== null && usage > limit) {
      violations.push({ resource, usage, limit });
    }
  }

  if (violations.length > 0) {
    const first = violations[0];
    if (!first) {
      return;
    }

    throw planLimit({
      scope: 'tenant',
      action: 'downgrade',
      resource: first.resource,
      usage: first.usage,
      limit: first.limit,
      targetPlan: { code: targetPlan.code, name: targetPlan.name },
      violations,
    });
  }
}

export async function assertUsageLimitTx(
  tx: Prisma.TransactionClient,
  tenantId: string,
  resource: TenantLimitResource,
  delta: number,
  action: 'create' | 'activate' | 'reactivate',
): Promise<void> {
  const tenant = await tx.tenant.findUnique({
    where: { id: tenantId },
    include: {
      subscription: {
        include: { plan: true, trialPlan: true },
      },
    },
  });

  if (!tenant) throw notFound(`Tenant ${tenantId} tidak ditemukan.`);
  if (!tenant.subscription) {
    throw subscriptionRequired();
  }

  const plan = tenant.subscription.plan;
  const limitPlan = limitPlanFor(tenant, tenant.subscription);
  const limit =
    resource === 'outlets'
      ? limitPlan.maxOutlets
      : resource === 'staff'
        ? limitPlan.maxStaff
        : limitPlan.maxProducts;

  const usage =
    resource === 'outlets'
      ? await tx.store.count({ where: { tenantId, isActive: true } })
      : resource === 'staff'
        ? await tx.staff.count({ where: { tenantId, isActive: true } })
        : await tx.product.count({ where: { tenantId, isActive: true } });

  if (limit !== null && usage + delta > limit) {
    throw planLimit({
      scope: 'tenant',
      action,
      resource,
      usage,
      limit,
      targetPlan: { code: plan.code, name: plan.name },
      violations: [{ resource, usage, limit }],
    });
  }
}
