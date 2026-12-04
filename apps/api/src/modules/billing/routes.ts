import {
  type BillingOverview,
  type InvoiceSummary,
  tenantInvoiceListQuerySchema,
  invoiceIdParamSchema,
  invoiceProofParamSchema,
  markNotificationsReadSchema,
  notificationIdParamSchema,
  changeOwnPlanSchema,
  SIGNUP_PLAN_CODES,
  planDisplayName,
} from '@pos/shared';

import { actorFromUser } from '../../lib/actor';
import { writeAudit } from '../../lib/audit';
import { clearEntitlementsCache, getEntitlements } from '../../lib/entitlements';
import { badRequest, notFound } from '../../lib/errors';
import { success, paginationMeta } from '../../lib/http';
import { prisma, prismaAdmin } from '../../lib/prisma';
import { readInvoiceProof, removeInvoiceProof, storeInvoiceProof } from '../../lib/storage';
import type { AppInstance } from '../../types';
import { loadOwnedTenantIds } from '../auth/google-tenant-picker';
import {
  invoiceDetailInclude,
  listActiveBankAccounts,
  submitInvoiceProof,
} from './invoice-service';
import { toInvoiceDetail, toInvoiceSummary } from './serializers';

function fileNameFromHeader(value: string | string[] | undefined): string | null {
  if (typeof value !== 'string') {
    return null;
  }

  let decoded = value;
  try {
    decoded = decodeURIComponent(value);
  } catch {
    decoded = value;
  }

  const base = decoded
    .split(/[\\/]/)
    .pop()
    ?.split('')
    .filter((character) => {
      const code = character.charCodeAt(0);
      return code >= 32 && code !== 127;
    })
    .join('')
    .trim();
  return base ? base.slice(0, 255) : null;
}

export async function billingRoutes(app: AppInstance): Promise<void> {
  // Ganti paket oleh OWNER (BASIC <-> Expert): berlaku segera, tanpa prorata. Turun paket tidak menghapus data;
  // modul di luar paket hanya disembunyikan dan penambahan di atas batas ditolak 402 batas_paket_tercapai.
  app.post(
    '/billing/plan',
    {
      preHandler: [app.requirePermission('view_billing')],
      schema: {
        tags: ['Billing'],
        summary: 'Ganti paket usaha (Basic atau Expert)',
        security: [{ bearerAuth: [] }],
        body: changeOwnPlanSchema,
      },
    },
    async (request) => {
      const tenantId = request.user.tenantId;
      const subscription = await prismaAdmin.subscription.findUnique({ where: { tenantId }, include: { plan: true } });
      if (!subscription || !(SIGNUP_PLAN_CODES as readonly string[]).includes(subscription.plan.code)) {
        throw badRequest('Paket usaha ini hanya dapat diganti oleh admin.');
      }
      if (subscription.plan.code !== request.body.plan) {
        const target = await prismaAdmin.plan.findUniqueOrThrow({ where: { code: request.body.plan } });
        await prismaAdmin.subscription.update({ where: { tenantId }, data: { planId: target.id, trialPlanId: null } });
        clearEntitlementsCache(tenantId);
        const from = planDisplayName(subscription.plan.code, subscription.plan.name);
        const to = planDisplayName(target.code, target.name);
        await writeAudit(actorFromUser(request.user), `Paket diganti dari ${from} ke ${to}`, 'subscription', tenantId, {
          from: subscription.plan.code,
          to: target.code,
        });
      }
      return success(await getEntitlements(tenantId));
    },
  );

  app.get(
    '/billing/overview',
    {
      preHandler: [app.requirePermission('view_billing')],
      schema: {
        tags: ['Billing'],
        summary: 'Ringkasan tagihan tenant',
        security: [{ bearerAuth: [] }],
      },
    },
    async (request) => {
      const entitlements = await getEntitlements(request.user.tenantId);
      const [openInvoices, bankAccounts] = await Promise.all([
        prisma.invoice.findMany({
          where: { status: { in: ['UNPAID', 'PENDING_VERIFICATION', 'OVERDUE'] } },
          orderBy: { dueAt: 'asc' },
          select: { id: true, totalAmount: true, dueAt: true },
        }),
        listActiveBankAccounts(),
      ]);

      const now = new Date();
      const owned = await prismaAdmin.tenant.findMany({
        where: { id: { in: await loadOwnedTenantIds(request.user) } },
        select: {
          id: true,
          slug: true,
          name: true,
          status: true,
          trialEndsAt: true,
          subscription: { select: { plan: { select: { code: true, name: true, price: true } } } },
        },
      });
      const businesses = owned
        .map((tenant) => {
          const trial = tenant.status === 'TRIAL' && tenant.trialEndsAt !== null && tenant.trialEndsAt > now;
          return {
            slug: tenant.slug,
            name: tenant.name,
            current: tenant.id === request.user.tenantId,
            planName: tenant.subscription ? planDisplayName(tenant.subscription.plan.code, tenant.subscription.plan.name) : '-',
            trialEndsAt: trial ? tenant.trialEndsAt!.toISOString() : null,
            // Selama trial Rp0; sesudahnya harga paket per usaha (Per Usaha = Rp50.000).
            amount: trial ? 0 : Number(tenant.subscription?.plan.price ?? 0),
          };
        })
        .sort((a, b) => Number(b.current) - Number(a.current) || a.name.localeCompare(b.name, 'id'));

      const oldestUnpaid = openInvoices.find(
        (invoice) => invoice.dueAt.getTime() <= Date.now(),
      ) ?? openInvoices[0];

      const overview: BillingOverview = {
        status: entitlements.status,
        planName: entitlements.plan.name,
        subscriptionEndsAt: entitlements.endsAt,
        graceEndsAt: entitlements.graceEndsAt,
        openInvoiceCount: openInvoices.length,
        openInvoiceTotal: openInvoices.reduce(
          (total, invoice) => total + Number(invoice.totalAmount),
          0,
        ),
        oldestUnpaidInvoiceId: oldestUnpaid?.id ?? null,
        bankAccounts: bankAccounts.map((account) => ({
          id: account.id,
          bankName: account.bankName,
          accountNumber: account.accountNumber,
          accountHolderName: account.accountHolderName,
          isActive: account.isActive,
          sortOrder: account.sortOrder,
        })),
        subscriptionBill: { total: businesses.reduce((sum, item) => sum + item.amount, 0), businesses },
      };

      return success(overview);
    },
  );

  app.get(
    '/billing/invoices',
    {
      preHandler: [app.requirePermission('view_billing')],
      schema: {
        tags: ['Billing'],
        summary: 'Daftar tagihan tenant',
        security: [{ bearerAuth: [] }],
        querystring: tenantInvoiceListQuerySchema,
      },
    },
    async (request) => {
      const { page, limit, status } = request.query;
      const where = status ? { status } : {};

      const [total, invoices] = await Promise.all([
        prisma.invoice.count({ where }),
        prisma.invoice.findMany({
          where,
          include: { _count: { select: { proofs: true } } },
          orderBy: { createdAt: 'desc' },
          skip: (page - 1) * limit,
          take: limit,
        }),
      ]);

      const items: InvoiceSummary[] = invoices.map((invoice) =>
        toInvoiceSummary(invoice, invoice._count.proofs),
      );

      return success(items, paginationMeta(total, page, limit));
    },
  );

  app.get(
    '/billing/invoices/:id',
    {
      preHandler: [app.requirePermission('view_billing')],
      schema: {
        tags: ['Billing'],
        summary: 'Detail tagihan tenant',
        security: [{ bearerAuth: [] }],
        params: invoiceIdParamSchema,
      },
    },
    async (request) => {
      const invoice = await prisma.invoice.findUnique({
        where: { id: request.params.id },
        include: invoiceDetailInclude,
      });

      if (!invoice) {
        throw notFound('Tagihan tidak ditemukan.');
      }

      return success(toInvoiceDetail(invoice));
    },
  );

  app.post(
    '/billing/invoices/:id/proof',
    {
      preHandler: [app.requirePermission('view_billing')],
      bodyLimit: 6 * 1024 * 1024,
      schema: {
        tags: ['Billing'],
        summary: 'Unggah bukti transfer',
        security: [{ bearerAuth: [] }],
        params: invoiceIdParamSchema,
      },
    },
    async (request) => {
      const body = request.body;
      if (!Buffer.isBuffer(body)) {
        throw badRequest('Kirim berkas bukti sebagai body biner dengan Content-Type yang sesuai.');
      }

      const invoice = await prisma.invoice.findUnique({
        where: { id: request.params.id },
        select: { id: true, tenantId: true, invoiceNo: true, status: true },
      });

      if (!invoice) {
        throw notFound('Tagihan tidak ditemukan.');
      }

      if (invoice.status === 'PAID' || invoice.status === 'CANCELLED') {
        throw badRequest('Tagihan ini tidak menerima bukti pembayaran baru.');
      }

      const contentType = request.headers['content-type']?.split(';')[0]?.trim();
      const originalName =
        fileNameFromHeader(request.headers['x-file-name']) ??
        `bukti-${invoice.invoiceNo}.${contentType === 'application/pdf' ? 'pdf' : 'jpg'}`;

      const stored = await storeInvoiceProof({
        tenantId: invoice.tenantId,
        invoiceId: invoice.id,
        originalName,
        buffer: body,
        declaredMimeType: contentType,
      });

      try {
        const updated = await submitInvoiceProof({
          tenantId: request.user.tenantId,
          invoiceId: invoice.id,
          staffId: request.user.sub,
          proof: stored,
        });

        return success(toInvoiceDetail(updated));
      } catch (error) {
        await removeInvoiceProof(stored.storageKey).catch(() => undefined);
        throw error;
      }
    },
  );

  app.get(
    '/billing/invoices/:id/proofs/:proofId',
    {
      preHandler: [app.requirePermission('view_billing')],
      schema: {
        tags: ['Billing'],
        summary: 'Unduh bukti transfer',
        security: [{ bearerAuth: [] }],
        params: invoiceProofParamSchema,
      },
    },
    async (request, reply) => {
      const proof = await prisma.invoiceProof.findFirst({
        where: { id: request.params.proofId, invoiceId: request.params.id },
      });

      if (!proof) {
        throw notFound('Bukti pembayaran tidak ditemukan.');
      }

      const buffer = await readInvoiceProof(proof.storageKey);
      return reply
        .header('content-type', proof.mimeType)
        .header('content-disposition', `inline; filename="${encodeURIComponent(proof.originalName)}"`)
        .header('cache-control', 'private, no-store')
        .send(buffer);
    },
  );

  app.get(
    '/billing/notifications',
    {
      preHandler: [app.requirePermission('view_billing')],
      schema: {
        tags: ['Billing'],
        summary: 'Notifikasi tenant',
        security: [{ bearerAuth: [] }],
      },
    },
    async () => {
      const [items, unreadCount] = await Promise.all([
        prisma.tenantNotification.findMany({
          orderBy: { createdAt: 'desc' },
          take: 50,
        }),
        prisma.tenantNotification.count({ where: { readAt: null } }),
      ]);

      return success({
        items: items.map((item) => ({
          id: item.id,
          type: item.type,
          title: item.title,
          message: item.message,
          readAt: item.readAt?.toISOString() ?? null,
          createdAt: item.createdAt.toISOString(),
        })),
        unreadCount,
      });
    },
  );

  app.post(
    '/billing/notifications/read',
    {
      preHandler: [app.requirePermission('view_billing')],
      schema: {
        tags: ['Billing'],
        summary: 'Tandai notifikasi dibaca',
        security: [{ bearerAuth: [] }],
        body: markNotificationsReadSchema,
      },
    },
    async (request) => {
      const now = new Date();
      await prisma.tenantNotification.updateMany({
        where: {
          readAt: null,
          ...(request.body.ids && request.body.ids.length > 0
            ? { id: { in: request.body.ids } }
            : {}),
        },
        data: { readAt: now },
      });

      return success({ readAt: now.toISOString() });
    },
  );

  app.post(
    '/billing/notifications/:id/read',
    {
      preHandler: [app.requirePermission('view_billing')],
      schema: {
        tags: ['Billing'],
        summary: 'Tandai satu notifikasi dibaca',
        security: [{ bearerAuth: [] }],
        params: notificationIdParamSchema,
      },
    },
    async (request) => {
      const now = new Date();
      const result = await prisma.tenantNotification.updateMany({
        where: { id: request.params.id, readAt: null },
        data: { readAt: now },
      });

      return success({ updated: result.count, readAt: now.toISOString() });
    },
  );
}
