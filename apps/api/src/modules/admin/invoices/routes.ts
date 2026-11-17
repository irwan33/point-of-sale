import {
  adminInvoiceListQuerySchema,
  createInvoiceSchema,
  invoiceIdParamSchema,
  invoiceProofParamSchema,
  rejectInvoiceSchema,
  verifyInvoiceSchema,
} from '@pos/shared';

import { writeAdminAudit } from '../../../lib/admin-audit';
import { badRequest, notFound } from '../../../lib/errors';
import { paginationMeta, success } from '../../../lib/http';
import { prismaAdmin as prisma } from '../../../lib/prisma';
import { readInvoiceProof } from '../../../lib/storage';
import type { AppInstance } from '../../../types';
import {
  cancelInvoice,
  generateInvoice,
  invoiceDetailInclude,
  invoiceListInclude,
  rejectInvoice,
  verifyInvoice,
} from '../../billing/invoice-service';
import { runBillingLifecycle } from '../../billing/jobs';
import { toAdminInvoiceDetail, toAdminInvoiceListItem } from '../../billing/serializers';

export async function adminInvoiceRoutes(app: AppInstance): Promise<void> {
  app.get(
    '/admin/invoices',
    {
      preHandler: [app.requireAdminRole()],
      schema: {
        tags: ['Admin'],
        summary: 'Daftar tagihan semua tenant',
        security: [{ bearerAuth: [] }],
        querystring: adminInvoiceListQuerySchema,
      },
    },
    async (request) => {
      const { page, limit, q, status, tenantId } = request.query;
      const where = {
        ...(status ? { status } : {}),
        ...(tenantId ? { tenantId } : {}),
        ...(q
          ? {
              OR: [
                { invoiceNo: { contains: q, mode: 'insensitive' as const } },
                { planName: { contains: q, mode: 'insensitive' as const } },
                { tenant: { name: { contains: q, mode: 'insensitive' as const } } },
                { tenant: { slug: { contains: q, mode: 'insensitive' as const } } },
              ],
            }
          : {}),
      };

      const [total, invoices] = await Promise.all([
        prisma.invoice.count({ where }),
        prisma.invoice.findMany({
          where,
          include: invoiceListInclude,
          orderBy: [{ createdAt: 'desc' }],
          skip: (page - 1) * limit,
          take: limit,
        }),
      ]);

      const items = invoices.map((invoice) =>
        toAdminInvoiceListItem(invoice, invoice._count.proofs),
      );

      return success(items, paginationMeta(total, page, limit));
    },
  );

  app.get(
    '/admin/invoices/:id',
    {
      preHandler: [app.requireAdminRole()],
      schema: {
        tags: ['Admin'],
        summary: 'Detail tagihan',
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

      return success(toAdminInvoiceDetail(invoice));
    },
  );

  app.post(
    '/admin/invoices',
    {
      preHandler: [app.requireAdminRole(['ADMIN', 'FINANCE'])],
      schema: {
        tags: ['Admin'],
        summary: 'Buat tagihan manual',
        security: [{ bearerAuth: [] }],
        body: createInvoiceSchema,
      },
    },
    async (request) => {
      const result = await generateInvoice(request.body);
      const invoice = await prisma.invoice.findUniqueOrThrow({
        where: { id: result.invoice.id },
        include: invoiceDetailInclude,
      });

      await writeAdminAudit({
        actor: request.admin,
        action: result.created
          ? `Membuat tagihan ${result.invoice.invoiceNo}`
          : `Membuka tagihan ${result.invoice.invoiceNo}`,
        entityType: 'invoice',
        entityId: result.invoice.id,
        tenantId: result.invoice.tenantId,
        after: {
          invoiceNo: result.invoice.invoiceNo,
          baseAmount: Number(result.invoice.baseAmount),
          totalAmount: Number(result.invoice.totalAmount),
          periodStart: result.invoice.periodStart.toISOString(),
          periodEnd: result.invoice.periodEnd.toISOString(),
        },
      });

      return success(toAdminInvoiceDetail(invoice));
    },
  );

  app.post(
    '/admin/invoices/:id/verify',
    {
      preHandler: [app.requireAdminRole(['ADMIN', 'FINANCE'])],
      schema: {
        tags: ['Admin'],
        summary: 'Verifikasi pembayaran tagihan',
        security: [{ bearerAuth: [] }],
        params: invoiceIdParamSchema,
        body: verifyInvoiceSchema,
      },
    },
    async (request) => {
      const result = await verifyInvoice({
        invoiceId: request.params.id,
        adminId: request.admin.id,
        ...request.body,
      });

      if (!result.alreadyVerified) {
        await writeAdminAudit({
          actor: request.admin,
          action: `Memverifikasi pembayaran ${result.invoice.invoiceNo}`,
          entityType: 'invoice',
          entityId: result.invoice.id,
          tenantId: result.tenantId,
          after: {
            status: result.invoice.status,
            totalAmount: Number(result.invoice.totalAmount),
            verifiedAt: result.invoice.verifiedAt?.toISOString() ?? null,
          },
        });
      }

      return success(toAdminInvoiceDetail(result.invoice));
    },
  );

  app.post(
    '/admin/invoices/:id/reject',
    {
      preHandler: [app.requireAdminRole(['ADMIN', 'FINANCE'])],
      schema: {
        tags: ['Admin'],
        summary: 'Tolak bukti pembayaran',
        security: [{ bearerAuth: [] }],
        params: invoiceIdParamSchema,
        body: rejectInvoiceSchema,
      },
    },
    async (request) => {
      const result = await rejectInvoice({
        invoiceId: request.params.id,
        adminId: request.admin.id,
        reason: request.body.reason,
      });

      await writeAdminAudit({
        actor: request.admin,
        action: `Menolak bukti pembayaran ${result.invoice.invoiceNo}`,
        entityType: 'invoice',
        entityId: result.invoice.id,
        tenantId: result.tenantId,
        after: {
          status: result.invoice.status,
          reason: request.body.reason,
        },
      });

      return success(toAdminInvoiceDetail(result.invoice));
    },
  );

  app.post(
    '/admin/invoices/:id/cancel',
    {
      preHandler: [app.requireAdminRole(['ADMIN'])],
      schema: {
        tags: ['Admin'],
        summary: 'Batalkan tagihan',
        security: [{ bearerAuth: [] }],
        params: invoiceIdParamSchema,
      },
    },
    async (request) => {
      const result = await cancelInvoice({
        invoiceId: request.params.id,
        adminId: request.admin.id,
      });

      await writeAdminAudit({
        actor: request.admin,
        action: `Membatalkan tagihan ${result.invoice.invoiceNo}`,
        entityType: 'invoice',
        entityId: result.invoice.id,
        tenantId: result.tenantId,
        after: { status: result.invoice.status },
      });

      return success(toAdminInvoiceDetail(result.invoice));
    },
  );

  app.get(
    '/admin/invoices/:id/proofs/:proofId',
    {
      preHandler: [app.requireAdminRole()],
      schema: {
        tags: ['Admin'],
        summary: 'Unduh bukti pembayaran',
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

  app.post(
    '/admin/jobs/subscription-lifecycle',
    {
      preHandler: [app.requireAdminRole(['ADMIN'])],
      schema: {
        tags: ['Admin'],
        summary: 'Jalankan siklus langganan dan tagihan',
        security: [{ bearerAuth: [] }],
      },
    },
    async (request) => {
      const result = await runBillingLifecycle();
      if (result.skipped) {
        throw badRequest('Job sedang berjalan di proses lain. Coba lagi beberapa saat.');
      }

      await writeAdminAudit({
        actor: request.admin,
        action: 'Menjalankan job siklus langganan',
        entityType: 'job',
        after: { ...result },
      });

      return success(result);
    },
  );
}
