import { randomInt } from 'node:crypto';

import type { Invoice } from '@pos/db';
import { OPEN_INVOICE_STATUSES, planDisplayName, type NotificationType } from '@pos/shared';

import { Prisma, prismaAdmin } from '../../lib/prisma';

import { getEnv } from '../../env';
import { badRequest, internalError, notFound } from '../../lib/errors';
import { clearEntitlementsCache } from '../../lib/entitlements';
import { getPaymentProvider } from './provider';

const MAX_INVOICE_NO_ATTEMPTS = 10;

export const invoiceDetailInclude = {
  tenant: { select: { id: true, name: true, slug: true } },
  proofs: { orderBy: { createdAt: 'desc' } },
  payments: {
    include: { verifiedBy: { select: { name: true } } },
    orderBy: { createdAt: 'desc' },
  },
  reviewedBy: { select: { name: true } },
  _count: { select: { proofs: true } },
} as const;

export const invoiceListInclude = {
  tenant: { select: { id: true, name: true, slug: true } },
  _count: { select: { proofs: true } },
} as const;

export function addDays(date: Date, days: number): Date {
  return new Date(date.getTime() + days * 86_400_000);
}

export function startOfDay(date: Date): Date {
  const result = new Date(date);
  result.setHours(0, 0, 0, 0);
  return result;
}

export function endOfDay(date: Date): Date {
  const result = new Date(date);
  result.setHours(23, 59, 59, 999);
  return result;
}

export function parseDateOnly(value: string): Date {
  const [yearPart, monthPart, dayPart] = value.split('-');
  const year = Number(yearPart);
  const month = Number(monthPart);
  const day = Number(dayPart);
  return new Date(year, month - 1, day, 0, 0, 0, 0);
}

async function nextInvoiceNo(tx: Prisma.TransactionClient, now: Date): Promise<string> {
  const prefix = `INV-${now.getFullYear()}${String(now.getMonth() + 1).padStart(2, '0')}`;

  for (let attempt = 0; attempt < MAX_INVOICE_NO_ATTEMPTS; attempt += 1) {
    const candidate = `${prefix}-${randomInt(10_000, 100_000)}`;
    const existing = await tx.invoice.findUnique({
      where: { invoiceNo: candidate },
      select: { id: true },
    });

    if (!existing) {
      return candidate;
    }
  }

  throw internalError('Gagal membuat nomor invoice unik.');
}

export interface GeneratedInvoice {
  invoice: Invoice;
  created: boolean;
}

export async function generateInvoice(input: {
  tenantId: string;
  planId?: string;
  periodStart?: string;
  periodEnd?: string;
  dueDate?: string;
  baseAmount?: number;
}): Promise<GeneratedInvoice> {
  const env = getEnv();

  return prismaAdmin.$transaction(
    async (tx) => {
      await tx.$queryRaw`SELECT "id" FROM "tenants" WHERE "id" = ${input.tenantId}::uuid FOR UPDATE`;

      const tenant = await tx.tenant.findUnique({
        where: { id: input.tenantId },
        include: { subscription: { include: { plan: true } } },
      });

      if (!tenant) {
        throw notFound('Tenant tidak ditemukan.');
      }

      if (tenant.status === 'TERMINATED') {
        throw badRequest('Tenant sudah berhenti; tagihan baru tidak dapat dibuat.');
      }

      if (!tenant.subscription) {
        throw internalError(`Subscription tenant ${tenant.name} belum tersedia.`);
      }

      const plan = input.planId
        ? await tx.plan.findUnique({ where: { id: input.planId } })
        : tenant.subscription.plan;

      if (!plan) {
        throw notFound('Paket tidak ditemukan.');
      }

      const now = new Date();
      const periodStart = input.periodStart
        ? parseDateOnly(input.periodStart)
        : startOfDay(
            tenant.subscription.currentPeriodEnd > now ? tenant.subscription.currentPeriodEnd : now,
          );
      const periodEnd = input.periodEnd
        ? endOfDay(parseDateOnly(input.periodEnd))
        : addDays(periodStart, env.INVOICE_PERIOD_DAYS);
      const dueAt = input.dueDate
        ? endOfDay(parseDateOnly(input.dueDate))
        : endOfDay(addDays(now, env.INVOICE_DUE_DAYS));

      if (periodEnd <= periodStart) {
        throw badRequest('Tanggal akhir periode harus setelah tanggal mulai.');
      }

      const existing = await tx.invoice.findUnique({
        where: {
          tenantId_periodStart_periodEnd: {
            tenantId: tenant.id,
            periodStart,
            periodEnd,
          },
        },
      });

      if (existing) {
        return { invoice: existing, created: false };
      }

      const baseAmount = input.baseAmount ?? Number(plan.price);
      const provider = getPaymentProvider('MANUAL_TRANSFER');
      const intent = await provider.createPaymentIntent({
        invoiceNo: 'TEMP',
        baseAmount,
        isUniqueCodeTaken: async (code) => {
          const count = await tx.invoice.count({
            where: {
              uniqueCode: code,
              status: { in: [...OPEN_INVOICE_STATUSES] },
            },
          });
          return count > 0;
        },
      });

      const invoiceNo = await nextInvoiceNo(tx, now);
      const invoice = await tx.invoice.create({
        data: {
          invoiceNo,
          tenantId: tenant.id,
          planId: plan.id,
          planName: planDisplayName(plan.code, plan.name),
          periodStart,
          periodEnd,
          periodDays: Math.max(1, Math.round((periodEnd.getTime() - periodStart.getTime()) / 86_400_000)),
          dueAt,
          baseAmount,
          uniqueCode: intent.uniqueCode,
          totalAmount: intent.totalAmount,
          status: 'UNPAID',
          paymentMethod: 'MANUAL_TRANSFER',
          providerRef: `MANUAL-${invoiceNo}`,
        },
      });

      return { invoice, created: true };
    },
    { isolationLevel: Prisma.TransactionIsolationLevel.Serializable, timeout: 15_000 },
  );
}

export async function listActiveBankAccounts() {
  return prismaAdmin.bankAccount.findMany({
    where: { isActive: true },
    orderBy: [{ sortOrder: 'asc' }, { bankName: 'asc' }],
  });
}

export async function notify(
  tx: Prisma.TransactionClient,
  input: {
    tenantId: string;
    type: NotificationType;
    title: string;
    message: string;
  },
): Promise<void> {
  await tx.tenantNotification.create({
    data: {
      tenantId: input.tenantId,
      type: input.type,
      title: input.title,
      message: input.message.slice(0, 1000),
    },
  });
}

export async function verifyInvoice(input: {
  invoiceId: string;
  adminId: string;
  amount?: number;
  reference?: string;
  note?: string;
  paidAt?: string;
}): Promise<{
  invoice: Prisma.InvoiceGetPayload<{ include: typeof invoiceDetailInclude }>;
  alreadyVerified: boolean;
  tenantId: string;
}> {
  const result = await prismaAdmin.$transaction(
    async (tx) => {
      await tx.$queryRaw`SELECT "id" FROM "invoices" WHERE "id" = ${input.invoiceId}::uuid FOR UPDATE`;

      const locked = await tx.invoice.findUnique({
        where: { id: input.invoiceId },
        select: {
          id: true,
          tenantId: true,
          status: true,
          baseAmount: true,
          totalAmount: true,
          periodDays: true,
          paymentMethod: true,
          invoiceNo: true,
        },
      });

      if (!locked) {
        throw notFound('Tagihan tidak ditemukan.');
      }

      if (locked.status === 'CANCELLED') {
        throw badRequest('Tagihan yang dibatalkan tidak dapat diverifikasi.');
      }

      if (locked.status === 'PAID') {
        const invoice = await tx.invoice.findUniqueOrThrow({
          where: { id: locked.id },
          include: invoiceDetailInclude,
        });
        return { invoice, alreadyVerified: true, tenantId: locked.tenantId };
      }

      await tx.$queryRaw`SELECT "id" FROM "tenants" WHERE "id" = ${locked.tenantId}::uuid FOR UPDATE`;

      const tenant = await tx.tenant.findUnique({
        where: { id: locked.tenantId },
        include: { subscription: true },
      });

      if (!tenant) {
        throw notFound('Tenant tidak ditemukan.');
      }

      if (tenant.status === 'TERMINATED') {
        throw badRequest('Tenant sudah berhenti; perpanjangan tidak dapat dilakukan.');
      }

      if (!tenant.subscription) {
        throw internalError(`Subscription tenant ${tenant.name} belum tersedia.`);
      }

      const baseAmount = Number(locked.baseAmount);
      const totalAmount = Number(locked.totalAmount);
      const amount = input.amount ?? totalAmount;

      if (amount < baseAmount) {
        throw badRequest(
          `Nominal pembayaran kurang dari harga paket (minimal ${baseAmount.toLocaleString('id-ID')}).`,
        );
      }

      const now = new Date();
      const previousEnd = tenant.subscription.currentPeriodEnd;
      const anchor = new Date(
        Math.max(
          now.getTime(),
          previousEnd.getTime(),
          tenant.subscriptionEndsAt?.getTime() ?? 0,
        ),
      );
      const newEnd = addDays(anchor, locked.periodDays);
      const periodStart = previousEnd > now ? previousEnd : now;

      await tx.invoice.update({
        where: { id: locked.id },
        data: {
          status: 'PAID',
          verifiedAt: now,
          reviewedAt: now,
          reviewedByAdminId: input.adminId,
          subscriptionExtendedAt: now,
          rejectionReason: null,
          lastReminderAt: now,
        },
      });

      await tx.invoicePayment.create({
        data: {
          tenantId: locked.tenantId,
          invoiceId: locked.id,
          amount,
          method: locked.paymentMethod,
          status: 'PAID',
          verifiedByAdminId: input.adminId,
          reference: input.reference ?? null,
          note: input.note ?? null,
          paidAt: input.paidAt ? endOfDay(parseDateOnly(input.paidAt)) : now,
        },
      });

      await tx.subscription.update({
        where: { tenantId: locked.tenantId },
        data: {
          currentPeriodStart: periodStart,
          currentPeriodEnd: newEnd,
        },
      });

      await tx.tenant.update({
        where: { id: locked.tenantId },
        data: {
          status: 'ACTIVE',
          subscriptionEndsAt: newEnd,
          suspendedAt: null,
          terminatedAt: null,
          deleteAfter: null,
        },
      });

      await notify(tx, {
        tenantId: locked.tenantId,
        type: 'INVOICE_PAID',
        title: 'Pembayaran berhasil diverifikasi',
        message: `Tagihan ${locked.invoiceNo} telah lunas. Langganan aktif hingga ${newEnd.toLocaleDateString('id-ID')}.`,
      });

      const invoice = await tx.invoice.findUniqueOrThrow({
        where: { id: locked.id },
        include: invoiceDetailInclude,
      });

      return { invoice, alreadyVerified: false, tenantId: locked.tenantId };
    },
    { isolationLevel: Prisma.TransactionIsolationLevel.Serializable, timeout: 15_000 },
  );

  if (!result.alreadyVerified) {
    clearEntitlementsCache(result.tenantId);
  }

  return result;
}

export async function rejectInvoice(input: {
  invoiceId: string;
  adminId: string;
  reason: string;
}): Promise<{
  invoice: Prisma.InvoiceGetPayload<{ include: typeof invoiceDetailInclude }>;
  tenantId: string;
}> {
  const result = await prismaAdmin.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT "id" FROM "invoices" WHERE "id" = ${input.invoiceId}::uuid FOR UPDATE`;

    const locked = await tx.invoice.findUnique({
      where: { id: input.invoiceId },
      select: { id: true, tenantId: true, status: true, invoiceNo: true },
    });

    if (!locked) {
      throw notFound('Tagihan tidak ditemukan.');
    }

    if (locked.status === 'PAID') {
      throw badRequest('Tagihan yang sudah lunas tidak dapat ditolak.');
    }

    if (locked.status === 'CANCELLED') {
      throw badRequest('Tagihan sudah dibatalkan.');
    }

    const now = new Date();
    const invoice = await tx.invoice.update({
      where: { id: locked.id },
      data: {
        status: 'UNPAID',
        rejectionReason: input.reason,
        reviewedAt: now,
        reviewedByAdminId: input.adminId,
      },
      include: invoiceDetailInclude,
    });

    await notify(tx, {
      tenantId: locked.tenantId,
      type: 'INVOICE_REJECTED',
      title: 'Bukti pembayaran ditolak',
      message: `Bukti untuk tagihan ${locked.invoiceNo} ditolak. Alasan: ${input.reason}. Silakan unggah bukti baru.`,
    });

    return { invoice, tenantId: locked.tenantId };
  });

  return result;
}

export async function cancelInvoice(input: {
  invoiceId: string;
  adminId: string;
}): Promise<{
  invoice: Prisma.InvoiceGetPayload<{ include: typeof invoiceDetailInclude }>;
  tenantId: string;
}> {
  const result = await prismaAdmin.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT "id" FROM "invoices" WHERE "id" = ${input.invoiceId}::uuid FOR UPDATE`;

    const locked = await tx.invoice.findUnique({
      where: { id: input.invoiceId },
      select: { id: true, tenantId: true, status: true },
    });

    if (!locked) {
      throw notFound('Tagihan tidak ditemukan.');
    }

    if (locked.status === 'PAID') {
      throw badRequest('Tagihan yang sudah lunas tidak dapat dibatalkan.');
    }

    const invoice = await tx.invoice.update({
      where: { id: locked.id },
      data: {
        status: 'CANCELLED',
        reviewedAt: new Date(),
        reviewedByAdminId: input.adminId,
      },
      include: invoiceDetailInclude,
    });

    return { invoice, tenantId: locked.tenantId };
  });

  return result;
}

export async function submitInvoiceProof(input: {
  tenantId: string;
  invoiceId: string;
  staffId: string;
  proof: {
    storageKey: string;
    originalName: string;
    mimeType: string;
    sizeBytes: number;
    sha256: string;
  };
}): Promise<Prisma.InvoiceGetPayload<{ include: typeof invoiceDetailInclude }>> {
  return prismaAdmin.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT "id" FROM "invoices" WHERE "id" = ${input.invoiceId}::uuid FOR UPDATE`;

    const invoice = await tx.invoice.findUnique({
      where: { id: input.invoiceId },
      select: { id: true, tenantId: true, status: true },
    });

    if (!invoice || invoice.tenantId !== input.tenantId) {
      throw notFound('Tagihan tidak ditemukan.');
    }

    if (invoice.status === 'PAID') {
      throw badRequest('Tagihan ini sudah lunas.');
    }

    if (invoice.status === 'CANCELLED') {
      throw badRequest('Tagihan ini sudah dibatalkan.');
    }

    await tx.invoiceProof.create({
      data: {
        tenantId: input.tenantId,
        invoiceId: invoice.id,
        storageKey: input.proof.storageKey,
        originalName: input.proof.originalName,
        mimeType: input.proof.mimeType,
        sizeBytes: input.proof.sizeBytes,
        sha256: input.proof.sha256,
        uploadedByStaffId: input.staffId,
      },
    });

    return tx.invoice.update({
      where: { id: invoice.id },
      data: {
        status: 'PENDING_VERIFICATION',
        rejectionReason: null,
      },
      include: invoiceDetailInclude,
    });
  });
}
