import {
  LOAN_STATUS_LABELS,
  TIMEZONE_IANA,
  createLoanPaymentSchema,
  createLoanSchema,
  loanIdParamSchema,
  loanListQuerySchema,
  updateLoanInstallmentsSchema,
  voidLoanSchema,
} from '@pos/shared';
import type { Prisma } from '@pos/db';

import { actorFromUser } from '../../lib/actor';
import { writeAudit } from '../../lib/audit';
import { badRequest, conflict, notFound } from '../../lib/errors';
import { paginationMeta, success } from '../../lib/http';
import { prisma } from '../../lib/prisma';
import { buildInstallmentSchedule } from '../../lib/loan-schedule';
import { numberValue } from '../../lib/serialization';
import { getStoreContext, getStoreTimezone } from '../../lib/store';
import type { AppInstance } from '../../types';

function dateOnly(value: string): Date {
  return new Date(`${value}T00:00:00.000Z`);
}

function dateKey(date: Date): string {
  return date.toISOString().slice(0, 10);
}

function todayInTimezone(timezone: ReturnType<typeof getStoreTimezone>): string {
  return new Intl.DateTimeFormat('en-CA', {
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    timeZone: TIMEZONE_IANA[timezone],
  }).format(new Date());
}

const loanInclude = {
  createdBy: { select: { name: true } },
  voidedBy: { select: { name: true } },
  payments: { orderBy: { date: 'asc' as const } },
  installments: {
    orderBy: { dueDate: 'asc' as const },
    include: { payments: { select: { principalAmount: true, interestAmount: true } } },
  },
} as const;

type LoanWithRelations = Prisma.LoanGetPayload<{ include: typeof loanInclude }>;

function serializeLoan(loan: LoanWithRelations) {
  const principal = numberValue(loan.principal);
  const paidPrincipal = loan.payments.reduce(
    (total, payment) => total + numberValue(payment.principalAmount),
    0,
  );
  const paidInterest = loan.payments.reduce(
    (total, payment) => total + numberValue(payment.interestAmount),
    0,
  );

  return {
    id: loan.id,
    lender: loan.lender,
    principal,
    disbursementDate: dateKey(loan.disbursementDate),
    annualRatePercent: numberValue(loan.annualRatePercent),
    tenorMonths: loan.tenorMonths,
    installmentMethod: loan.installmentMethod,
    accrueInterest: loan.accrueInterest,
    status: loan.status,
    statusLabel: LOAN_STATUS_LABELS[loan.status],
    paidPrincipal,
    outstandingPrincipal: Math.max(0, principal - paidPrincipal),
    paidInterest,
    currentPortion: null,
    createdById: loan.createdById,
    createdByName: loan.createdBy?.name ?? null,
    createdAt: loan.createdAt.toISOString(),
    voidedAt: loan.voidedAt?.toISOString() ?? null,
    voidedById: loan.voidedById,
    voidedByName: loan.voidedBy?.name ?? null,
    voidReason: loan.voidReason,
    payments: loan.payments.map((payment) => ({
      id: payment.id,
      date: dateKey(payment.date),
      principalAmount: numberValue(payment.principalAmount),
      interestAmount: numberValue(payment.interestAmount),
      method: payment.method,
      installmentId: payment.installmentId,
      varianceAmount: numberValue(payment.varianceAmount),
      createdAt: payment.createdAt.toISOString(),
    })),
    installments: loan.installments.map((installment) => ({
      id: installment.id,
      dueDate: dateKey(installment.dueDate),
      principalAmount: numberValue(installment.principalAmount),
      interestAmount: numberValue(installment.interestAmount),
      status: installment.status,
      paidPrincipal: installment.payments.reduce(
        (total, payment) => total + numberValue(payment.principalAmount),
        0,
      ),
      paidInterest: installment.payments.reduce(
        (total, payment) => total + numberValue(payment.interestAmount),
        0,
      ),
    })),
  };
}

export async function loanRoutes(app: AppInstance): Promise<void> {
  app.get(
    '/loans',
    {
      preHandler: [app.requirePermission('view_reports')],
      schema: {
        tags: ['Loans'],
        summary: 'Daftar pinjaman',
        security: [{ bearerAuth: [] }],
        querystring: loanListQuerySchema,
      },
    },
    async (request) => {
      const { page, limit, status } = request.query;
      const where = status ? { status } : {};
      const [total, loans] = await Promise.all([
        prisma.loan.count({ where }),
        prisma.loan.findMany({
          where,
          include: loanInclude,
          orderBy: [{ disbursementDate: 'desc' }, { createdAt: 'desc' }],
          skip: (page - 1) * limit,
          take: limit,
        }),
      ]);

      return success(
        loans.map(serializeLoan),
        paginationMeta(total, page, limit),
      );
    },
  );

  app.post(
    '/loans',
    {
      preHandler: [app.requirePermission('manage_loans')],
      schema: {
        tags: ['Loans'],
        summary: 'Tambah pinjaman',
        security: [{ bearerAuth: [] }],
        body: createLoanSchema,
      },
    },
    async (request) => {
      const store = await getStoreContext();
      const timezone = getStoreTimezone(store);
      const today = todayInTimezone(timezone);

      if (request.body.disbursementDate > today) {
        throw badRequest('Tanggal pencairan tidak boleh di masa depan.');
      }

      const schedule = buildInstallmentSchedule({
        principal: request.body.principal,
        annualRatePercent: request.body.annualRatePercent,
        tenorMonths: request.body.tenorMonths,
        disbursementDate: dateOnly(request.body.disbursementDate),
        method: request.body.installmentMethod,
      });

      const loan = await prisma.$transaction(async (tx) => {
        const created = await tx.loan.create({
          data: {
            tenantId: request.user.tenantId,
            lender: request.body.lender,
            principal: request.body.principal,
            disbursementDate: dateOnly(request.body.disbursementDate),
            annualRatePercent: request.body.annualRatePercent,
            tenorMonths: request.body.tenorMonths,
            installmentMethod: request.body.installmentMethod,
            accrueInterest: request.body.accrueInterest,
            createdById: request.user.sub,
          },
        });

        await tx.loanInstallment.createMany({
          data: schedule.map((installment) => ({
            tenantId: request.user.tenantId,
            loanId: created.id,
            dueDate: installment.dueDate,
            principalAmount: installment.principalAmount,
            interestAmount: installment.interestAmount,
          })),
        });

        return tx.loan.findUniqueOrThrow({
          where: { id: created.id },
          include: loanInclude,
        });
      });

      await writeAudit(
        actorFromUser(request.user),
        `Menambah pinjaman ${loan.lender}`,
        'loan',
        loan.id,
        { principal: request.body.principal },
      );

      return success(serializeLoan(loan));
    },
  );

  app.post(
    '/loans/:id/payments',
    {
      preHandler: [app.requirePermission('manage_loans')],
      schema: {
        tags: ['Loans'],
        summary: 'Bayar pokok/bunga pinjaman',
        security: [{ bearerAuth: [] }],
        params: loanIdParamSchema,
        body: createLoanPaymentSchema,
      },
    },
    async (request) => {
      const store = await getStoreContext();
      const timezone = getStoreTimezone(store);
      const today = todayInTimezone(timezone);

      if (request.body.date > today) {
        throw badRequest('Tanggal pembayaran tidak boleh di masa depan.');
      }

      const loan = await prisma.$transaction(async (tx) => {
        await tx.$queryRaw`SELECT "id" FROM "loans" WHERE "id" = ${request.params.id}::uuid FOR UPDATE`;
        const current = await tx.loan.findUnique({
          where: { id: request.params.id },
          include: { payments: true },
        });
        if (!current) {
          throw notFound('Pinjaman tidak ditemukan.');
        }
        if (current.status === 'VOID' || current.voidedAt) {
          throw badRequest('Pinjaman yang di-void tidak dapat dibayar.');
        }

        const paid = current.payments.reduce(
          (total, payment) => total + numberValue(payment.principalAmount),
          0,
        );
        if (paid + request.body.principalAmount > numberValue(current.principal) + 0.0001) {
          throw badRequest('Pembayaran pokok melebihi sisa pinjaman.');
        }

        let installment: {
          id: string;
          loanId: string;
          status: 'SCHEDULED' | 'PAID' | 'VOID';
          principalAmount: Prisma.Decimal;
          interestAmount: Prisma.Decimal;
        } | null = null;
        if (request.body.installmentId) {
          installment = await tx.loanInstallment.findUnique({
            where: { id: request.body.installmentId },
          });
          if (!installment || installment.loanId !== current.id) {
            throw badRequest('Angsuran tidak ditemukan pada pinjaman ini.');
          }
          if (installment.status !== 'SCHEDULED') {
            throw badRequest('Angsuran ini sudah dibayar atau di-void.');
          }
        }

        const scheduledTotal = installment
          ? numberValue(installment.principalAmount) + numberValue(installment.interestAmount)
          : 0;
        const paymentTotal = request.body.principalAmount + request.body.interestAmount;
        const varianceAmount = installment ? Math.round((paymentTotal - scheduledTotal) * 100) / 100 : 0;

        await tx.loanPayment.create({
          data: {
            tenantId: request.user.tenantId,
            loanId: current.id,
            date: dateOnly(request.body.date),
            principalAmount: request.body.principalAmount,
            interestAmount: request.body.interestAmount,
            method: request.body.method,
            installmentId: request.body.installmentId ?? null,
            varianceAmount,
            createdById: request.user.sub,
          },
        });

        if (installment) {
          const linkedPayments = await tx.loanPayment.findMany({
            where: { installmentId: installment.id },
            select: { principalAmount: true, interestAmount: true },
          });
          const paidTotal = linkedPayments.reduce(
            (total, payment) => total + numberValue(payment.principalAmount) + numberValue(payment.interestAmount),
            0,
          );
          if (paidTotal >= scheduledTotal - 0.01) {
            await tx.loanInstallment.update({
              where: { id: installment.id },
              data: { status: 'PAID' },
            });
          }
        }

        const nextPaid = paid + request.body.principalAmount;
        return tx.loan.update({
          where: { id: current.id },
          data: {
            status:
              nextPaid >= numberValue(current.principal) - 0.0001 ? 'PAID' : 'ACTIVE',
          },
          include: loanInclude,
        });
      });

      await writeAudit(
        actorFromUser(request.user),
        `Membayar pinjaman ${loan.lender}`,
        'loan',
        loan.id,
        {
          principal: request.body.principalAmount,
          interest: request.body.interestAmount,
        },
      );

      return success(serializeLoan(loan));
    },
  );

  app.put(
    '/loans/:id/installments',
    {
      preHandler: [app.requirePermission('manage_loans')],
      schema: {
        tags: ['Loans'],
        summary: 'Ubah jadwal angsuran manual',
        security: [{ bearerAuth: [] }],
        params: loanIdParamSchema,
        body: updateLoanInstallmentsSchema,
      },
    },
    async (request) => {
      const totalPrincipal = request.body.installments.reduce(
        (total, installment) => total + installment.principalAmount,
        0,
      );

      const loan = await prisma.$transaction(async (tx) => {
        await tx.$queryRaw`SELECT "id" FROM "loans" WHERE "id" = ${request.params.id}::uuid FOR UPDATE`;
        const current = await tx.loan.findUnique({
          where: { id: request.params.id },
          include: { payments: true, installments: true },
        });
        if (!current) {
          throw notFound('Pinjaman tidak ditemukan.');
        }
        if (current.status === 'VOID' || current.voidedAt) {
          throw badRequest('Pinjaman yang di-void tidak dapat diubah jadwalnya.');
        }
        if (current.payments.length > 0) {
          throw conflict('Jadwal tidak dapat diubah setelah ada pembayaran.');
        }
        if (Math.abs(totalPrincipal - numberValue(current.principal)) > 0.01) {
          throw badRequest('Total pokok jadwal harus sama dengan pokok pinjaman.');
        }

        const before = current.installments.map((installment) => ({
          dueDate: dateKey(installment.dueDate),
          principalAmount: numberValue(installment.principalAmount),
          interestAmount: numberValue(installment.interestAmount),
        }));

        await tx.loanInstallment.deleteMany({ where: { loanId: current.id } });
        await tx.loanInstallment.createMany({
          data: request.body.installments.map((installment) => ({
            tenantId: request.user.tenantId,
            loanId: current.id,
            dueDate: dateOnly(installment.dueDate),
            principalAmount: installment.principalAmount,
            interestAmount: installment.interestAmount,
          })),
        });

        const updated = await tx.loan.findUniqueOrThrow({
          where: { id: current.id },
          include: loanInclude,
        });

        await writeAudit(
          actorFromUser(request.user),
          `Mengubah jadwal angsuran ${current.lender}`,
          'loan',
          current.id,
          { before, after: request.body.installments },
        );

        return updated;
      });

      return success(serializeLoan(loan));
    },
  );

  app.post(
    '/loans/:id/void',
    {
      preHandler: [app.requirePermission('manage_loans')],
      schema: {
        tags: ['Loans'],
        summary: 'Void pinjaman',
        security: [{ bearerAuth: [] }],
        params: loanIdParamSchema,
        body: voidLoanSchema,
      },
    },
    async (request) => {
      const before = await prisma.loan.findUnique({
        where: { id: request.params.id },
        include: loanInclude,
      });
      if (!before) {
        throw notFound('Pinjaman tidak ditemukan.');
      }
      if (before.status === 'VOID' || before.voidedAt) {
        throw badRequest('Pinjaman sudah di-void.');
      }

      const linkedAssets = await prisma.fixedAsset.count({
        where: { loanId: before.id, status: 'ACTIVE' },
      });
      if (linkedAssets > 0) {
        throw conflict('Void aset tetap yang terkait pinjaman ini terlebih dahulu.');
      }

      const loan = await prisma.loan.update({
        where: { id: before.id },
        data: {
          status: 'VOID',
          voidedAt: new Date(),
          voidedById: request.user.sub,
          voidReason: request.body.reason,
        },
        include: loanInclude,
      });

      await writeAudit(
        actorFromUser(request.user),
        `Void pinjaman ${before.lender}`,
        'loan',
        before.id,
        { reason: request.body.reason },
      );

      return success(serializeLoan(loan));
    },
  );
}
