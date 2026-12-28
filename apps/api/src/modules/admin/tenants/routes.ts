import { createHash } from 'node:crypto';

import { createRandomToken } from '@pos/shared';

import { getEnv } from '../../../env';
import { createTenant, normalizeTenantSlug, assertTenantSlug } from '../../../lib/tenant-provisioning';
import {
  changeTenantPlanSchema,
  DEFAULT_STORE_PROFILE,
  createTenantSchema,
  deleteTenantSchema,
  extendTenantSchema,
  tenantIdParamSchema,
  tenantListQuerySchema,
  updateTenantSchema,
  updateTenantFeaturesSchema,
  updateTenantStatusSchema,
  type TenantStatus,
  type TenantSummary,
} from '@pos/shared';

import { writeAdminAudit } from '../../../lib/admin-audit';
import { deleteTenants } from '../../../lib/delete-tenant';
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
import { linkStaffEmail, sendAccountAccessNotice } from '../../../lib/account-links';
import type { AppInstance } from '../../../types';

function addDays(date: Date, days: number): Date {
  return new Date(date.getTime() + days * 86_400_000);
}

function tenantSubdomainUrl(slug: string): string {
  const base = new URL(getEnv().PUBLIC_APP_URL);
  const port = base.port ? `:${base.port}` : '';
  return `${base.protocol}//${slug}.${getEnv().domain.baseDomain}${port}`;
}

function tenantSetupUrl(token: string): string {
  const url = new URL('/setup-owner', getEnv().PUBLIC_APP_URL);
  url.searchParams.set('token', token);
  return url.toString();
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
  const owner = tenant.staff[0];
  const ownerSetupPending =
    !owner ||
    Boolean(
      owner.setupTokenHash &&
        owner.setupTokenExpiresAt &&
        owner.setupTokenExpiresAt.getTime() > Date.now(),
    );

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
    subdomainUrl: tenantSubdomainUrl(tenant.slug),
    ownerSetupPending,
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
                { name: { contains: q } },
                { slug: { contains: q } },
                { ownerName: { contains: q } },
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

      const [owner, store] = await Promise.all([
        prisma.staff.findFirst({
          where: { tenantId: tenant.id, role: 'OWNER' },
          orderBy: { createdAt: 'asc' },
          select: { id: true, email: true },
        }),
        prisma.store.findFirst({
          where: { tenantId: tenant.id },
          orderBy: { createdAt: 'asc' },
          select: { email: true, address: true },
        }),
      ]);
      const link = owner
        ? await prisma.staffIdentity.findUnique({ where: { staffId: owner.id }, select: { identityId: true } })
        : null;
      const identity = link
        ? await prisma.accountIdentity.findUnique({ where: { id: link.identityId }, select: { email: true } })
        : null;
      // Profil toko baru berisi contoh bawaan; itu bukan kontak tenant.
      const own = (value: string | null | undefined, fallback: string) =>
        value && value !== fallback ? value : null;

      return success({
        tenant: await toTenantSummary(tenant, usage),
        entitlements,
        addons: { qr: tenant.qrAddon },
        contact: {
          email:
            identity?.email ?? owner?.email ?? own(store?.email, DEFAULT_STORE_PROFILE.email),
          address: own(store?.address, DEFAULT_STORE_PROFILE.address),
        },
      });
    },
  );

  app.delete(
    '/admin/tenants/:id',
    {
      preHandler: [app.requireAdminRole(['ADMIN'])],
      schema: {
        tags: ['Admin'],
        summary: 'Hapus tenant beserta seluruh datanya (permanen)',
        security: [{ bearerAuth: [] }],
        params: tenantIdParamSchema,
        body: deleteTenantSchema,
      },
    },
    async (request) => {
      const tenant = await loadTenant(request.params.id);
      if (request.body.confirmSlug !== tenant.slug) {
        throw badRequest('Slug konfirmasi tidak cocok.');
      }

      await deleteTenants({ id: tenant.id });
      // Log tetap ada setelah tenant terhapus (relasi audit SetNull), jadi ditulis tanpa tenantId.
      await writeAdminAudit({
        actor: request.admin,
        action: `Menghapus tenant ${tenant.name} (${tenant.slug})`,
        entityType: 'tenant',
        entityId: tenant.id,
        before: { name: tenant.name, slug: tenant.slug, status: tenant.status },
      });
      clearEntitlementsCache(tenant.id);
      return success({ id: tenant.id });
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
      const slug = normalizeTenantSlug(request.body.slug || request.body.name);
      try {
        assertTenantSlug(slug);
      } catch (error) {
        throw badRequest(error instanceof Error ? error.message : 'Slug tenant tidak valid.');
      }

      const result = await prisma.$transaction(async (tx) => {
        const existing = await tx.tenant.findUnique({ where: { slug }, select: { id: true } });
        if (existing) throw badRequest('Slug tenant sudah digunakan.');

        const provisioning = await createTenant(tx, {
          name: request.body.name,
          slug,
          ownerName: request.body.ownerName,
          planId: plan.id,
          trialDays: request.body.trialDays,
          notes: request.body.notes,
          now,
          actorName: 'Admin platform',
        });
        const created = provisioning.tenant;
        if (request.body.ownerEmail) {
          await linkStaffEmail(tx, {
            tenantId: created.id,
            staffId: provisioning.ownerId,
            email: request.body.ownerEmail,
            name: request.body.ownerName || request.body.ownerEmail,
          });
        }

        return { created, provisioning };
      });
      const tenant = result.created;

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
          ownerSetupTokenIssued: true,
          ownerSetupExpiresAt: result.provisioning.setupExpiresAt.toISOString(),
        },
      });

      if (request.body.ownerEmail) {
        await sendAccountAccessNotice({ email: request.body.ownerEmail, tenantName: tenant.name, role: 'OWNER' });
      }
      clearEntitlementsCache(tenant.id);
      const loaded = await loadTenant(tenant.id);
      const summary = await toTenantSummary(loaded, await getTenantUsage(tenant.id));
      return success({
        ...summary,
        ownerSetupUrl: tenantSetupUrl(result.provisioning.setupToken),
      });
    },
  );

  app.post(
    '/admin/tenants/:id/owner-setup-link',
    {
      preHandler: [app.requireAdminRole(['ADMIN'])],
      schema: {
        tags: ['Admin'],
        summary: 'Buat tautan setup PIN OWNER',
        security: [{ bearerAuth: [] }],
        params: tenantIdParamSchema,
      },
    },
    async (request) => {
      const tenant = await loadTenant(request.params.id);
      const owner = await prisma.staff.findFirst({
        where: { tenantId: tenant.id, role: 'OWNER' },
        select: { id: true },
      });
      if (!owner) throw badRequest('OWNER belum tersedia; jalankan provisioning tenant.');

      const token = createRandomToken(24);
      const expiresAt = new Date(Date.now() + 7 * 86_400_000);
      await prisma.staff.update({
        where: { id: owner.id },
        data: {
          setupTokenHash: createHash('sha256').update(token).digest('hex'),
          setupTokenExpiresAt: expiresAt,
          mustChangePin: true,
        },
      });

      await writeAdminAudit({
        actor: request.admin,
        action: `Membuat tautan setup OWNER ${tenant.name}`,
        entityType: 'tenant',
        entityId: tenant.id,
        tenantId: tenant.id,
        after: { ownerId: owner.id, expiresAt: expiresAt.toISOString() },
      });

      return success({
        ownerSetupUrl: tenantSetupUrl(token),
        expiresAt: expiresAt.toISOString(),
      });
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
    '/admin/tenants/:id/features',
    {
      preHandler: [app.requireAdminRole(['ADMIN'])],
      schema: {
        tags: ['Admin'],
        summary: 'Aktifkan atau matikan add-on Meja & QR tenant',
        security: [{ bearerAuth: [] }],
        params: tenantIdParamSchema,
        body: updateTenantFeaturesSchema,
      },
    },
    async (request) => {
      const before = await loadTenant(request.params.id);
      const tenant = await prisma.tenant.update({
        where: { id: before.id },
        data: { qrAddon: request.body.qr },
        include: tenantInclude,
      });

      await writeAdminAudit({
        actor: request.admin,
        action: `${request.body.qr ? 'Mengaktifkan' : 'Mematikan'} add-on Meja & QR ${tenant.name}`,
        entityType: 'tenant',
        entityId: tenant.id,
        tenantId: tenant.id,
        before: { qrAddon: before.qrAddon },
        after: { qrAddon: tenant.qrAddon },
      });

      clearEntitlementsCache(tenant.id);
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
      // Trial yang habis (Jatuh tempo, belum pernah ada tagihan lunas) kembali ke Uji coba.
      const reopenTrial =
        before.status === 'OVERDUE' &&
        before.trialEndsAt !== null &&
        (await prisma.invoice.count({ where: { tenantId: before.id, status: 'PAID' } })) === 0;
      const trial = before.status === 'TRIAL' || reopenTrial;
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
          data: trial
            ? { trialEndsAt: nextEnd, ...(reopenTrial ? { status: 'TRIAL' as const } : {}) }
            : { subscriptionEndsAt: nextEnd },
          include: tenantInclude,
        });
      });

      await writeAdminAudit({
        actor: request.admin,
        action: `Memperpanjang ${tenant.name} ${request.body.days} hari`,
        entityType: 'tenant_subscription',
        entityId: tenant.id,
        tenantId: tenant.id,
        before: { status: before.status, endsAt: serviceEndsAt(before)?.toISOString() ?? null },
        after: { status: tenant.status, endsAt: nextEnd.toISOString() },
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
