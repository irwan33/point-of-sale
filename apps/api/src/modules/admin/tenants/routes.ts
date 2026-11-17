import {
  changeTenantPlanSchema,
  createTenantSchema,
  extendTenantSchema,
  tenantIdParamSchema,
  tenantListQuerySchema,
  updateTenantSchema,
  updateTenantStatusSchema,
  type TenantStatus,
  type TenantSummary,
} from '@pos/shared';

import { writeAdminAudit } from '../../../lib/admin-audit';
import {
  assertPlanDowngradeAllowed,
  clearEntitlementsCache,
  getEntitlements,
  getTenantUsage,
  toPlanSummary,
} from '../../../lib/entitlements';
import { badRequest, internalError, notFound } from '../../../lib/errors';
import { success } from '../../../lib/http';
import { prismaAdmin as prisma } from '../../../lib/prisma';
import { tenantInclude, type TenantWithSubscription } from '../../../lib/query-types';
import type { AppInstance } from '../../../types';

function addDays(date: Date, days: number): Date {
  return new Date(date.getTime() + days * 86_400_000);
}

function serviceEndsAt(tenant: TenantWithSubscription): Date | null {
  return tenant.status === 'TRIAL'
    ? tenant.trialEndsAt
    : (tenant.subscription?.currentPeriodEnd ?? tenant.subscriptionEndsAt);
}

async function toTenantSummary(
  tenant: TenantWithSubscription,
  usage: Awaited<ReturnType<typeof getTenantUsage>>,
): Promise<TenantSummary> {
  if (!tenant.subscription) {
    throw internalError(`Subscription tenant ${tenant.name} belum tersedia.`);
  }

  const endsAt = serviceEndsAt(tenant);

  return {
    id: tenant.id,
    name: tenant.name,
    slug: tenant.slug,
    ownerName: tenant.ownerName,
    status: tenant.status,
    plan: toPlanSummary(tenant.subscription.plan),
    trialEndsAt: tenant.trialEndsAt?.toISOString() ?? null,
    subscriptionEndsAt: endsAt?.toISOString() ?? null,
    suspendedAt: tenant.suspendedAt?.toISOString() ?? null,
    terminatedAt: tenant.terminatedAt?.toISOString() ?? null,
    deleteAfter: tenant.deleteAfter?.toISOString() ?? null,
    notes: tenant.notes,
    usage,
    createdAt: tenant.createdAt.toISOString(),
    updatedAt: tenant.updatedAt.toISOString(),
  };
}

async function loadTenant(tenantId: string): Promise<TenantWithSubscription> {
  const tenant = await prisma.tenant.findUnique({
    where: { id: tenantId },
    include: tenantInclude,
  });

  if (!tenant) {
    throw notFound('Tenant tidak ditemukan.');
  }

  if (!tenant.subscription) {
    throw internalError(`Subscription tenant ${tenant.name} belum tersedia.`);
  }

  return tenant;
}

export async function adminTenantRoutes(app: AppInstance): Promise<void> {
  app.get(
    '/admin/tenants',
    {
      preHandler: [app.requireAdminRole()],
      schema: {
        tags: ['Admin'],
        summary: 'Daftar tenant',
        security: [{ bearerAuth: [] }],
        querystring: tenantListQuerySchema,
      },
    },
    async (request) => {
      const { page, limit, q, status, planId } = request.query;
      const where = {
        ...(status ? { status } : {}),
        ...(planId ? { subscription: { is: { planId } } } : {}),
        ...(q
          ? {
              OR: [
                { name: { contains: q, mode: 'insensitive' as const } },
                { slug: { contains: q, mode: 'insensitive' as const } },
                { ownerName: { contains: q, mode: 'insensitive' as const } },
              ],
            }
          : {}),
      };

      const [total, tenants] = await Promise.all([
        prisma.tenant.count({ where }),
        prisma.tenant.findMany({
          where,
          include: tenantInclude,
          orderBy: { createdAt: 'desc' },
          skip: (page - 1) * limit,
          take: limit,
        }),
      ]);

      const items = await Promise.all(
        tenants.map(async (tenant) => toTenantSummary(tenant, await getTenantUsage(tenant.id))),
      );

      return success(items, {
        page,
        limit,
        total,
        totalPages: total === 0 ? 0 : Math.ceil(total / limit),
      });
    },
  );

  app.get(
    '/admin/tenants/:id',
    {
      preHandler: [app.requireAdminRole()],
      schema: {
        tags: ['Admin'],
        summary: 'Detail tenant dan entitlements',
        security: [{ bearerAuth: [] }],
        params: tenantIdParamSchema,
      },
    },
    async (request) => {
      const tenant = await loadTenant(request.params.id);
      const [usage, entitlements] = await Promise.all([
        getTenantUsage(tenant.id),
        getEntitlements(tenant.id),
      ]);

      return success({
        tenant: await toTenantSummary(tenant, usage),
        entitlements,
      });
    },
  );

  app.post(
    '/admin/tenants',
    {
      preHandler: [app.requireAdminRole(['ADMIN'])],
      schema: {
        tags: ['Admin'],
        summary: 'Buat tenant baru',
        security: [{ bearerAuth: [] }],
        body: createTenantSchema,
      },
    },
    async (request) => {
      const plan = await prisma.plan.findUnique({
        where: { id: request.body.planId },
      });

      if (!plan || !plan.isActive) {
        throw badRequest('Paket tidak ditemukan atau tidak aktif.');
      }

      const now = new Date();
      const trialEndsAt = addDays(now, request.body.trialDays);
      const tenant = await prisma.$transaction(async (tx) => {
        const created = await tx.tenant.create({
          data: {
            name: request.body.name,
            slug: request.body.slug,
            ownerName: request.body.ownerName,
            status: 'TRIAL',
            trialEndsAt,
            notes: request.body.notes,
          },
        });

        await tx.subscription.create({
          data: {
            tenantId: created.id,
            planId: plan.id,
            currentPeriodStart: now,
            currentPeriodEnd: trialEndsAt,
          },
        });

        return created;
      });

      await writeAdminAudit({
        actor: request.admin,
        action: `Membuat tenant ${tenant.name}`,
        entityType: 'tenant',
        entityId: tenant.id,
        tenantId: tenant.id,
        after: {
          name: tenant.name,
          slug: tenant.slug,
          plan: plan.code,
          status: 'TRIAL',
          trialEndsAt: trialEndsAt.toISOString(),
        },
      });

      clearEntitlementsCache(tenant.id);
      const loaded = await loadTenant(tenant.id);
      return success(await toTenantSummary(loaded, await getTenantUsage(tenant.id)));
    },
  );

  app.patch(
    '/admin/tenants/:id',
    {
      preHandler: [app.requireAdminRole(['ADMIN'])],
      schema: {
        tags: ['Admin'],
        summary: 'Ubah data tenant',
        security: [{ bearerAuth: [] }],
        params: tenantIdParamSchema,
        body: updateTenantSchema,
      },
    },
    async (request) => {
      const before = await loadTenant(request.params.id);
      const tenant = await prisma.tenant.update({
        where: { id: before.id },
        data: request.body,
        include: tenantInclude,
      });

      await writeAdminAudit({
        actor: request.admin,
        action: `Mengubah data tenant ${tenant.name}`,
        entityType: 'tenant',
        entityId: tenant.id,
        tenantId: tenant.id,
        before: {
          name: before.name,
          ownerName: before.ownerName,
          notes: before.notes,
        },
        after: {
          name: tenant.name,
          ownerName: tenant.ownerName,
          notes: tenant.notes,
        },
      });

      return success(await toTenantSummary(tenant, await getTenantUsage(tenant.id)));
    },
  );

  app.patch(
    '/admin/tenants/:id/status',
    {
      preHandler: [app.requireAdminRole(['ADMIN'])],
      schema: {
        tags: ['Admin'],
        summary: 'Ubah status tenant',
        security: [{ bearerAuth: [] }],
        params: tenantIdParamSchema,
        body: updateTenantStatusSchema,
      },
    },
    async (request) => {
      const before = await loadTenant(request.params.id);
      const status = request.body.status as TenantStatus;
      const now = new Date();
      const endsAt = serviceEndsAt(before);
      const deleteAfter =
        status === 'TERMINATED' ? addDays(endsAt && endsAt > now ? endsAt : now, 60) : null;

      const tenant = await prisma.tenant.update({
        where: { id: before.id },
        data: {
          status,
          suspendedAt: status === 'SUSPENDED' ? now : null,
          terminatedAt: status === 'TERMINATED' ? now : null,
          deleteAfter,
        },
        include: tenantInclude,
      });

      await writeAdminAudit({
        actor: request.admin,
        action: `Mengubah status ${tenant.name}: ${before.status} → ${status}`,
        entityType: 'tenant',
        entityId: tenant.id,
        tenantId: tenant.id,
        before: { status: before.status },
        after: { status, reason: request.body.reason },
      });

      clearEntitlementsCache(tenant.id);
      return success(await toTenantSummary(tenant, await getTenantUsage(tenant.id)));
    },
  );

  app.patch(
    '/admin/tenants/:id/plan',
    {
      preHandler: [app.requireAdminRole(['ADMIN'])],
      schema: {
        tags: ['Admin'],
        summary: 'Ubah paket tenant',
        security: [{ bearerAuth: [] }],
        params: tenantIdParamSchema,
        body: changeTenantPlanSchema,
      },
    },
    async (request) => {
      const before = await loadTenant(request.params.id);
      const targetPlan = await prisma.plan.findUnique({
        where: { id: request.body.planId },
      });

      if (!targetPlan || !targetPlan.isActive) {
        throw badRequest('Paket tidak ditemukan atau tidak aktif.');
      }

      const entitlements = await getEntitlements(before.id);
      assertPlanDowngradeAllowed(entitlements, {
        code: targetPlan.code,
        name: targetPlan.name,
        maxOutlets: targetPlan.maxOutlets,
        maxStaff: targetPlan.maxStaff,
        maxProducts: targetPlan.maxProducts,
      });

      const previousPlanId = before.subscription?.planId;
      await prisma.subscription.update({
        where: { tenantId: before.id },
        data: { planId: targetPlan.id },
      });

      await writeAdminAudit({
        actor: request.admin,
        action: `Mengubah paket ${before.name}: ${entitlements.plan.name} → ${targetPlan.name}`,
        entityType: 'tenant_plan',
        entityId: before.id,
        tenantId: before.id,
        before: { planId: previousPlanId, plan: entitlements.plan.code },
        after: { planId: targetPlan.id, plan: targetPlan.code },
      });

      clearEntitlementsCache(before.id);
      const tenant = await loadTenant(before.id);
      return success(await toTenantSummary(tenant, await getTenantUsage(tenant.id)));
    },
  );

  app.post(
    '/admin/tenants/:id/extend',
    {
      preHandler: [app.requireAdminRole(['ADMIN'])],
      schema: {
        tags: ['Admin'],
        summary: 'Perpanjang masa langganan tenant',
        security: [{ bearerAuth: [] }],
        params: tenantIdParamSchema,
        body: extendTenantSchema,
      },
    },
    async (request) => {
      const before = await loadTenant(request.params.id);
      if (!before.subscription) {
        throw internalError('Subscription tenant tidak ditemukan.');
      }

      const now = new Date();
      const base =
        before.status === 'TRIAL'
          ? (before.trialEndsAt ?? now)
          : before.subscription.currentPeriodEnd;
      const nextEnd = addDays(base > now ? base : now, request.body.days);

      const tenant = await prisma.$transaction(async (tx) => {
        await tx.subscription.update({
          where: { tenantId: before.id },
          data: { currentPeriodEnd: nextEnd },
        });

        return tx.tenant.update({
          where: { id: before.id },
          data:
            before.status === 'TRIAL' ? { trialEndsAt: nextEnd } : { subscriptionEndsAt: nextEnd },
          include: tenantInclude,
        });
      });

      await writeAdminAudit({
        actor: request.admin,
        action: `Memperpanjang ${tenant.name} ${request.body.days} hari`,
        entityType: 'tenant_subscription',
        entityId: tenant.id,
        tenantId: tenant.id,
        before: { endsAt: serviceEndsAt(before)?.toISOString() ?? null },
        after: { endsAt: nextEnd.toISOString() },
      });

      clearEntitlementsCache(tenant.id);
      return success(await toTenantSummary(tenant, await getTenantUsage(tenant.id)));
    },
  );

  app.get(
    '/admin/tenants/:id/entitlements',
    {
      preHandler: [app.requireAdminRole()],
      schema: {
        tags: ['Admin'],
        summary: 'Entitlements tenant',
        security: [{ bearerAuth: [] }],
        params: tenantIdParamSchema,
      },
    },
    async (request) => success(await getEntitlements(request.params.id)),
  );
}
