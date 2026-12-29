import type { TimezoneCode } from '@pos/shared';

import { prisma } from './prisma';
import { numberValue } from './serialization';
import { sumHandovers } from './shipping';
import { endOfLocalDateExclusive } from './time';

function dateOnly(value: string): Date {
  return new Date(`${value}T00:00:00.000Z`);
}

export async function computeSystemCash(input: {
  storeId: string;
  tenantId: string;
  date: string;
  timezone: TimezoneCode;
}): Promise<number> {
  const dateFilter = { lte: dateOnly(input.date) };
  // Pembayaran bertimestamp: potong di akhir hari lokal toko, bukan tengah malam UTC.
  const dayEnd = endOfLocalDateExclusive(input.date, input.timezone);

  const [
    payments,
    expenses,
    purchasePayments,
    purchaseRefunds,
    equityEntries,
    fixedAssets,
    loans,
    loanPayments,
    otherIncomes,
    handovers,
  ] = await Promise.all([
    prisma.payment.findMany({
      where: {
        order: { storeId: input.storeId },
        status: { in: ['PAID', 'REFUNDED'] },
        createdAt: { lt: dayEnd },
      },
      select: { amount: true, status: true },
    }),
    prisma.expense.aggregate({
      where: {
        voidedAt: null,
        category: { in: ['GAJI', 'SEWA', 'UTILITAS', 'LAINNYA'] },
        date: dateFilter,
      },
      _sum: { amount: true },
    }),
    prisma.purchasePayment.aggregate({
      where: { purchase: { status: { not: 'VOID' } }, date: dateFilter },
      _sum: { amount: true },
    }),
    prisma.purchaseRefund.aggregate({
      where: { purchase: { status: { not: 'VOID' } }, date: dateFilter },
      _sum: { amount: true },
    }),
    prisma.ownerEquityEntry.findMany({
      where: {
        voidedAt: null,
        type: { in: ['SETORAN_TUNAI', 'PRIVE'] },
        date: dateFilter,
      },
      select: { type: true, amount: true },
    }),
    prisma.fixedAsset.aggregate({
      where: {
        status: 'ACTIVE',
        fundingSource: 'KAS',
        acquisitionDate: dateFilter,
      },
      _sum: { cost: true },
    }),
    prisma.loan.aggregate({
      where: { status: { not: 'VOID' }, disbursementDate: dateFilter },
      _sum: { principal: true },
    }),
    prisma.loanPayment.findMany({
      where: { loan: { status: { not: 'VOID' } }, date: dateFilter },
      select: { principalAmount: true, interestAmount: true },
    }),
    prisma.otherIncome.aggregate({
      where: { voidedAt: null, date: dateFilter },
      _sum: { amount: true },
    }),
    sumHandovers(input.storeId, { lte: input.date }),
  ]);

  const netPayments = payments.reduce(
    (total, payment) =>
      total +
      (payment.status === 'PAID' ? numberValue(payment.amount) : -numberValue(payment.amount)),
    0,
  );
  const equityCash = equityEntries.reduce(
    (total, entry) =>
      total +
      (entry.type === 'SETORAN_TUNAI' ? numberValue(entry.amount) : -numberValue(entry.amount)),
    0,
  );
  const loanPaymentCash = loanPayments.reduce(
    (total, payment) =>
      total + numberValue(payment.principalAmount) + numberValue(payment.interestAmount),
    0,
  );

  return (
    netPayments -
    (expenses._sum.amount ?? 0) -
    numberValue(purchasePayments._sum.amount) +
    numberValue(purchaseRefunds._sum.amount) +
    equityCash -
    numberValue(fixedAssets._sum.cost) +
    numberValue(loans._sum.principal) -
    loanPaymentCash +
    numberValue(otherIncomes._sum.amount) -
    // Ongkir yang sudah diserahkan ke kurir keluar dari laci; bukan biaya.
    handovers
  );
}
