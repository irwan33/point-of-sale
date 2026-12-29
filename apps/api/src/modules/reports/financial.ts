import { financialReportQuerySchema, type ExpenseCategory } from '@pos/shared';

import { accumulatedDepreciation, depreciationForPeriod } from '../../lib/depreciation';
import { assertFeature, getEntitlements } from '../../lib/entitlements';
import { success } from '../../lib/http';
import { prisma } from '../../lib/prisma';
import { numberValue } from '../../lib/serialization';
import { loadShippingFlows, sumHandovers, sumShippingFlows } from '../../lib/shipping';
import { getStoreContext, getStoreTimezone } from '../../lib/store';
import { endOfLocalDateExclusive, localDateString, startOfLocalDate } from '../../lib/time';
import type { AppInstance } from '../../types';

const FOOD_CATEGORY_HINTS = ['makan', 'food', 'dessert', 'snack', 'pastry', 'bakery', 'cake', 'roti'];
// BELANJA_BAHAN (BASIC) adalah arus kas keluar, bukan beban Laba Rugi.
const CASH_EXPENSE_CATEGORIES: ExpenseCategory[] = ['GAJI', 'SEWA', 'UTILITAS', 'LAINNYA', 'BELANJA_BAHAN'];

function isFoodCategory(name: string | null | undefined): boolean {
  const value = (name ?? '').toLowerCase();
  return FOOD_CATEGORY_HINTS.some((hint) => value.includes(hint));
}

function monthStart(dateString: string): string {
  return `${dateString.slice(0, 7)}-01`;
}

function dateOnly(value: string): Date {
  return new Date(`${value}T00:00:00.000Z`);
}

async function historicalInventoryValue(storeId: string, asOfEnd: Date): Promise<number> {
  const movements = await prisma.stockMovement.findMany({
    where: {
      storeId,
      isPhysical: true,
      type: {
        in: [
          'OPENING',
          'OPENING_BALANCE',
          'PURCHASE',
          'CONSUMPTION',
          'WASTE',
          'ADJUSTMENT',
          'REVERSAL',
        ],
      },
      createdAt: { lt: asOfEnd },
    },
    orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
    select: {
      ingredientId: true,
      quantity: true,
      unitCost: true,
      ingredient: { select: { costPerBaseUnit: true } },
    },
  });

  const states = new Map<string, { quantity: number; value: number }>();

  for (const movement of movements) {
    const state = states.get(movement.ingredientId) ?? { quantity: 0, value: 0 };
    const quantity = numberValue(movement.quantity);
    const averageCost = state.quantity > 0 ? state.value / state.quantity : 0;

    if (quantity >= 0) {
      const unitCost =
        movement.unitCost !== null
          ? numberValue(movement.unitCost)
          : numberValue(movement.ingredient.costPerBaseUnit);
      state.quantity += quantity;
      state.value += quantity * unitCost;
    } else {
      const outgoing = Math.abs(quantity);
      const unitCost = movement.unitCost !== null ? numberValue(movement.unitCost) : averageCost;
      state.quantity = Math.max(0, state.quantity - outgoing);
      state.value = Math.max(0, state.value - outgoing * unitCost);
      if (state.quantity <= 1e-9) {
        state.quantity = 0;
        state.value = 0;
      }
    }

    states.set(movement.ingredientId, state);
  }

  return [...states.values()].reduce((total, state) => total + state.value, 0);
}

async function openingBalanceValueToAsOf(storeId: string, asOfEnd: Date): Promise<number> {
  const movements = await prisma.stockMovement.findMany({
    where: {
      storeId,
      type: 'OPENING_BALANCE',
      isPhysical: true,
      createdAt: { lt: asOfEnd },
    },
    select: { quantity: true, unitCost: true },
  });

  return movements.reduce(
    (total, movement) =>
      total + numberValue(movement.quantity) * numberValue(movement.unitCost),
    0,
  );
}

export async function financialReportRoutes(app: AppInstance): Promise<void> {
  app.get(
    '/reports/financial',
    {
      preHandler: [app.requirePermission('view_reports')],
      schema: {
        tags: ['Reports'],
        summary: 'Laporan keuangan: laba rugi, neraca, arus kas',
        security: [{ bearerAuth: [] }],
        querystring: financialReportQuerySchema,
      },
    },
    async (request) => {
      const store = await getStoreContext();
      // Paket tanpa Neraca (BASIC): Laba Rugi dan arus kas bersih periode saja, tanpa saldo kas awal/akhir.
      const entitlements = await getEntitlements(store.tenantId);
      const withBalance = entitlements.features.bal;
      // `asOf` = tanggal posisi Neraca; meminta Neraca tanpa fitur `bal` ditolak 402.
      if (request.query.asOf) {
        assertFeature(entitlements, 'bal');
      }
      const timezone = getStoreTimezone(store);
      const now = new Date();
      const today = localDateString(now, timezone);
      const from = request.query.from ?? monthStart(today);
      const to = request.query.to ?? today;
      const asOf = request.query.asOf ?? to;

      const fromStart = startOfLocalDate(from, timezone);
      const toEnd = endOfLocalDateExclusive(to, timezone);
      const asOfEnd = endOfLocalDateExclusive(asOf, timezone);

      async function netCash(input: {
        paymentCutoff: Date;
        dateCutoff: string;
        includeOnCutoff: boolean;
      }): Promise<number> {
        const dateFilter = input.includeOnCutoff
          ? { lte: dateOnly(input.dateCutoff) }
          : { lt: dateOnly(input.dateCutoff) };
        const [
          payments,
          expenseTotal,
          purchasePaymentTotal,
          purchaseRefundTotal,
          equityEntries,
          fixedAssetPurchases,
          loans,
          loanPayments,
          otherIncomes,
          handovers,
        ] = await Promise.all([
          prisma.payment.findMany({
            where: {
              order: { storeId: store.id },
              status: { in: ['PAID', 'REFUNDED'] },
              createdAt: { lt: input.paymentCutoff },
            },
            select: { amount: true, status: true },
          }),
          prisma.expense.aggregate({
            where: {
              voidedAt: null,
              category: { in: CASH_EXPENSE_CATEGORIES },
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
          sumHandovers(
            store.id,
            input.includeOnCutoff ? { lte: input.dateCutoff } : { lt: input.dateCutoff },
          ),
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
            (entry.type === 'SETORAN_TUNAI'
              ? numberValue(entry.amount)
              : -numberValue(entry.amount)),
          0,
        );
        const loanPaymentCash = loanPayments.reduce(
          (total, payment) =>
            total + numberValue(payment.principalAmount) + numberValue(payment.interestAmount),
          0,
        );

        return (
          netPayments -
          (expenseTotal._sum.amount ?? 0) -
          numberValue(purchasePaymentTotal._sum.amount) +
          numberValue(purchaseRefundTotal._sum.amount) +
          equityCash -
          numberValue(fixedAssetPurchases._sum.cost) +
          numberValue(loans._sum.principal) -
          loanPaymentCash +
          numberValue(otherIncomes._sum.amount) -
          handovers
        );
      }

      const [
        periodPayments,
        periodPaidOrders,
        periodExpenses,
        periodSupplierPayments,
        periodSupplierRefunds,
        periodEquityEntries,
        equityToAsOf,
        openingBalanceToAsOf,
        cumulativeCustomerPayments,
        cumulativePaidOrders,
        cumulativeExpenseRows,
        openingEquityAppliedCount,
        legacyDepreciationCount,
        cashBefore,
        cashAtPeriodEnd,
        cashAtAsOf,
        inventory,
        purchaseTotalToAsOf,
        purchasePaidToAsOf,
        purchaseRefundToAsOf,
        fixedAssets,
        loans,
        periodLoanPayments,
        loanPaymentsToAsOf,
        periodOtherIncome,
        periodZeroHppOrders,
        cumulativeOtherIncome,
        latestCashCount,
        activePeriodClose,
        shippingFlows,
        periodHandovers,
        handoversToAsOf,
      ] = await Promise.all([
        prisma.payment.findMany({
          where: {
            order: { storeId: store.id },
            status: { in: ['PAID', 'REFUNDED'] },
            createdAt: { gte: fromStart, lt: toEnd },
          },
          select: {
            id: true,
            amount: true,
            status: true,
            order: {
              select: {
                items: {
                  select: {
                    lineTotal: true,
                    product: { select: { category: { select: { name: true } } } },
                  },
                },
                payments: {
                  select: { status: true, createdAt: true },
                },
              },
            },
          },
        }),
        prisma.order.findMany({
          where: {
            storeId: store.id,
            paymentStatus: 'PAID',
            status: { not: 'CANCELLED' },
            createdAt: { gte: fromStart, lt: toEnd },
          },
          select: { hppAmount: true },
        }),
        prisma.expense.findMany({
          where: {
            voidedAt: null,
            category: { not: 'PENYUSUTAN' },
            date: { gte: dateOnly(from), lte: dateOnly(to) },
          },
          select: { category: true, amount: true },
        }),
        prisma.purchasePayment.findMany({
          where: { purchase: { status: { not: 'VOID' } }, date: { gte: dateOnly(from), lte: dateOnly(to) } },
          select: { amount: true },
        }),
        prisma.purchaseRefund.findMany({
          where: { purchase: { status: { not: 'VOID' } }, date: { gte: dateOnly(from), lte: dateOnly(to) } },
          select: { amount: true },
        }),
        prisma.ownerEquityEntry.findMany({
          where: {
            voidedAt: null,
            type: { in: ['SETORAN_TUNAI', 'PRIVE'] },
            date: { gte: dateOnly(from), lte: dateOnly(to) },
          },
          select: { type: true, amount: true },
        }),
        prisma.ownerEquityEntry.findMany({
          where: { voidedAt: null, date: { lte: dateOnly(asOf) } },
          select: { type: true, amount: true },
        }),
        openingBalanceValueToAsOf(store.id, asOfEnd),
        prisma.payment.findMany({
          where: {
            order: { storeId: store.id },
            status: { in: ['PAID', 'REFUNDED'] },
            createdAt: { lt: asOfEnd },
          },
          select: { amount: true, status: true },
        }),
        prisma.order.findMany({
          where: {
            storeId: store.id,
            paymentStatus: 'PAID',
            status: { not: 'CANCELLED' },
            createdAt: { lt: asOfEnd },
          },
          select: { hppAmount: true },
        }),
        prisma.expense.findMany({
          where: {
            voidedAt: null,
            category: { not: 'PENYUSUTAN' },
            date: { lte: dateOnly(asOf) },
          },
          select: { amount: true },
        }),
        prisma.ownerEquityEntry.count({
          where: {
            voidedAt: null,
            type: 'SETORAN_PERSEDIAAN_AWAL',
            date: { lte: dateOnly(asOf) },
          },
        }),
        prisma.expense.count({
          where: {
            voidedAt: null,
            category: 'PENYUSUTAN',
            date: { lte: dateOnly(asOf) },
          },
        }),
        netCash({ paymentCutoff: fromStart, dateCutoff: from, includeOnCutoff: false }),
        netCash({ paymentCutoff: toEnd, dateCutoff: to, includeOnCutoff: true }),
        netCash({ paymentCutoff: asOfEnd, dateCutoff: asOf, includeOnCutoff: true }),
        historicalInventoryValue(store.id, asOfEnd),
        prisma.purchase.aggregate({
          where: { date: { lte: dateOnly(asOf) }, status: { not: 'VOID' } },
          _sum: { totalAmount: true },
        }),
        prisma.purchasePayment.aggregate({
          where: { purchase: { status: { not: 'VOID' } }, date: { lte: dateOnly(asOf) } },
          _sum: { amount: true },
        }),
        prisma.purchaseRefund.aggregate({
          where: { purchase: { status: { not: 'VOID' } }, date: { lte: dateOnly(asOf) } },
          _sum: { amount: true },
        }),
        prisma.fixedAsset.findMany({
          where: { status: 'ACTIVE', voidedAt: null },
          select: {
            id: true,
            acquisitionDate: true,
            cost: true,
            salvageValue: true,
            usefulLifeMonths: true,
            voidedAt: true,
            fundingSource: true,
          },
        }),
        prisma.loan.findMany({
          where: { status: { not: 'VOID' } },
          include: {
            payments: true,
            installments: {
              include: {
                payments: { select: { principalAmount: true, interestAmount: true } },
              },
            },
          },
        }),
        prisma.loanPayment.findMany({
          where: {
            loan: { status: { not: 'VOID' } },
            date: { gte: dateOnly(from), lte: dateOnly(to) },
          },
          select: { principalAmount: true, interestAmount: true },
        }),
        prisma.loanPayment.findMany({
          where: {
            loan: { status: { not: 'VOID' } },
            date: { lte: dateOnly(asOf) },
          },
          select: { principalAmount: true, interestAmount: true },
        }),
        prisma.otherIncome.aggregate({
          where: {
            voidedAt: null,
            date: { gte: dateOnly(from), lte: dateOnly(to) },
          },
          _sum: { amount: true },
        }),
        prisma.order.findMany({
          where: {
            storeId: store.id,
            paymentStatus: 'PAID',
            status: { not: 'CANCELLED' },
            confirmedAt: { not: null },
            hppAmount: 0,
            createdAt: { gte: fromStart, lt: toEnd },
          },
          select: { total: true, shippingAmount: true },
        }),
        prisma.otherIncome.aggregate({
          where: { voidedAt: null, date: { lte: dateOnly(asOf) } },
          _sum: { amount: true },
        }),
        prisma.cashCount.findFirst({
          where: { voidedAt: null, date: { lte: dateOnly(asOf) } },
          orderBy: [{ date: 'desc' }, { createdAt: 'desc' }],
          select: { id: true, date: true, difference: true },
        }),
        prisma.periodClose.findFirst({
          where: { tenantId: store.tenantId, yearMonth: to.slice(0, 7), reopenedAt: null },
          select: { yearMonth: true, closedAt: true },
        }),
        loadShippingFlows(store.id),
        sumHandovers(store.id, { gte: from, lte: to }),
        sumHandovers(store.id, { lte: asOf }),
      ]);

      let beverageRevenue = 0;
      let foodRevenue = 0;
      let periodRevenue = 0;
      let priorPeriodRefund = 0;
      // Ongkir titipan kurir dikeluarkan dari penjualan per baris pembayaran (diterima saat lunas, kembali saat refund penuh).
      const shippingByPayment = new Map(
        shippingFlows.map((flow) => [flow.paymentId, flow.received + flow.returned]),
      );

      for (const payment of periodPayments) {
        const salesAmount = numberValue(payment.amount) - (shippingByPayment.get(payment.id) ?? 0);
        const signedAmount = payment.status === 'PAID' ? salesAmount : -salesAmount;

        if (
          payment.status === 'REFUNDED' &&
          payment.order.payments.some(
            (history) => history.status === 'PAID' && history.createdAt < fromStart,
          )
        ) {
          priorPeriodRefund += salesAmount;
          continue;
        }

        periodRevenue += signedAmount;

        const itemTotal = payment.order.items.reduce(
          (total, item) => total + numberValue(item.lineTotal),
          0,
        );
        if (itemTotal <= 0) {
          beverageRevenue += signedAmount;
          continue;
        }
        for (const item of payment.order.items) {
          const share = (numberValue(item.lineTotal) / itemTotal) * signedAmount;
          if (isFoodCategory(item.product?.category?.name)) {
            foodRevenue += share;
          } else {
            beverageRevenue += share;
          }
        }
      }

      const cogs = periodPaidOrders.reduce(
        (total, order) => total + numberValue(order.hppAmount),
        0,
      );

      const expenseByCategory = new Map<ExpenseCategory, number>();
      for (const expense of periodExpenses) {
        expenseByCategory.set(
          expense.category,
          (expenseByCategory.get(expense.category) ?? 0) + expense.amount,
        );
      }

      const salaries = expenseByCategory.get('GAJI') ?? 0;
      const rent = expenseByCategory.get('SEWA') ?? 0;
      const utilities = expenseByCategory.get('UTILITAS') ?? 0;
      const otherExpenses = expenseByCategory.get('LAINNYA') ?? 0;
      const rawMaterials = expenseByCategory.get('BELANJA_BAHAN') ?? 0;
      const depreciation = fixedAssets.reduce(
        (total, asset) =>
          total +
          depreciationForPeriod(
            {
              acquisitionDate: asset.acquisitionDate,
              cost: numberValue(asset.cost),
              salvageValue: numberValue(asset.salvageValue),
              usefulLifeMonths: asset.usefulLifeMonths,
              voidedAt: asset.voidedAt,
            },
            dateOnly(from),
            dateOnly(to),
          ),
        0,
      );
      const cashInterestExpense = periodLoanPayments.reduce(
        (total, payment) => total + numberValue(payment.interestAmount),
        0,
      );
      const totalOperatingExpenses = salaries + rent + utilities + otherExpenses + depreciation;
      const periodRevenueWithOther = periodRevenue + (numberValue(periodOtherIncome._sum.amount));
      const grossProfit = periodRevenueWithOther - cogs - priorPeriodRefund;

      const activeLoans = loans.filter((loan) => loan.status !== 'VOID');

      /** Bunga angsuran SCHEDULED yang diakru (accrueInterest) dengan jatuh tempo memenuhi `due`. */
      function accruedInterest(due: (dueDate: Date) => boolean): number {
        return activeLoans.reduce((total, loan) => {
          if (!loan.accrueInterest) return total;
          return (
            total +
            loan.installments
              .filter((installment) => installment.status === 'SCHEDULED' && due(installment.dueDate))
              .reduce((sum, installment) => sum + numberValue(installment.interestAmount), 0)
          );
        }, 0);
      }
      const accruedInterestAt = (date: Date) => accruedInterest((dueDate) => dueDate <= date);

      // Periode inklusif [from, to] seperti kueri lain: angsuran yang jatuh tempo tepat di `from` ikut dihitung.
      const interestExpense =
        cashInterestExpense +
        accruedInterest((dueDate) => dueDate >= dateOnly(from) && dueDate <= dateOnly(to));
      const netProfit = grossProfit - totalOperatingExpenses - interestExpense;
      const grossMargin = periodRevenueWithOther > 0 ? (grossProfit / periodRevenueWithOther) * 100 : 0;
      const netMargin = periodRevenueWithOther > 0 ? (netProfit / periodRevenueWithOther) * 100 : 0;

      const activeAssetsAsOf = fixedAssets.filter(
        (asset) => asset.acquisitionDate <= dateOnly(asOf),
      );
      const equipmentCost = activeAssetsAsOf.reduce(
        (total, asset) => total + numberValue(asset.cost),
        0,
      );
      const accumulatedDepreciationToAsOf = activeAssetsAsOf.reduce(
        (total, asset) =>
          total +
          accumulatedDepreciation(
            {
              acquisitionDate: asset.acquisitionDate,
              cost: numberValue(asset.cost),
              salvageValue: numberValue(asset.salvageValue),
              usefulLifeMonths: asset.usefulLifeMonths,
              voidedAt: asset.voidedAt,
            },
            dateOnly(asOf),
          ),
        0,
      );
      const netBookValue = equipmentCost - accumulatedDepreciationToAsOf;

      const cashAssetsPeriod = fixedAssets
        .filter(
          (asset) =>
            asset.fundingSource === 'KAS' &&
            asset.acquisitionDate >= dateOnly(from) &&
            asset.acquisitionDate <= dateOnly(to),
        )
        .reduce((total, asset) => total + numberValue(asset.cost), 0);

      const periodLoanDisbursement = activeLoans
        .filter(
          (loan) =>
            loan.disbursementDate >= dateOnly(from) && loan.disbursementDate <= dateOnly(to),
        )
        .reduce((total, loan) => total + numberValue(loan.principal), 0);
      const periodLoanPrincipal = periodLoanPayments.reduce(
        (total, payment) => total + numberValue(payment.principalAmount),
        0,
      );
      const twelveMonthsLater = new Date(
        dateOnly(asOf).getTime() + 365 * 86_400_000,
      );
      let shortTermLoan = 0;
      let longTermLoan = 0;
      let unclassifiedLoan = 0;
      const scheduleExists = activeLoans.some((loan) => loan.installments.length > 0);

      for (const loan of activeLoans) {
        if (loan.disbursementDate > dateOnly(asOf)) {
          continue;
        }

        if (loan.installments.length > 0) {
          let loanShort = 0;
          let loanLong = 0;
          for (const installment of loan.installments) {
            if (installment.status !== 'SCHEDULED') {
              continue;
            }
            const paid = installment.payments.reduce(
              (sum, payment) => sum + numberValue(payment.principalAmount),
              0,
            );
            const remaining = Math.max(
              0,
              numberValue(installment.principalAmount) - paid,
            );
            if (installment.dueDate <= twelveMonthsLater) {
              loanShort += remaining;
            } else {
              loanLong += remaining;
            }
          }

          const unlinkedPaid = loan.payments
            .filter(
              (payment) => !payment.installmentId && payment.date <= dateOnly(asOf),
            )
            .reduce((sum, payment) => sum + numberValue(payment.principalAmount), 0);
          let reduction = unlinkedPaid;
          const shortReduction = Math.min(loanShort, reduction);
          loanShort -= shortReduction;
          reduction -= shortReduction;
          loanLong = Math.max(0, loanLong - reduction);

          shortTermLoan += loanShort;
          longTermLoan += loanLong;
        } else {
          const paid = loan.payments
            .filter((payment) => payment.date <= dateOnly(asOf))
            .reduce((sum, payment) => sum + numberValue(payment.principalAmount), 0);
          unclassifiedLoan += Math.max(0, numberValue(loan.principal) - paid);
        }
      }

      const bankLoan = shortTermLoan + longTermLoan + unclassifiedLoan;
      const interestPayable = accruedInterestAt(dateOnly(asOf));

      const shippingToAsOf = sumShippingFlows(shippingFlows, { to: asOfEnd });
      // Titipan ongkir: kewajiban ke kurir. Saldo negatif (ongkir dikembalikan setelah diserahkan) tampil sebagai piutang.
      const shippingDepositBalance = shippingToAsOf.received - shippingToAsOf.returned - handoversToAsOf;
      const shippingDeposit = Math.max(0, shippingDepositBalance);
      const shippingReceivable = Math.max(0, -shippingDepositBalance);
      const currentAssets = cashAtAsOf + inventory + shippingReceivable;
      const totalAssets = currentAssets + netBookValue;

      const netPurchasePayments =
        numberValue(purchasePaidToAsOf._sum.amount) -
        numberValue(purchaseRefundToAsOf._sum.amount);
      const tradePayable = Math.max(
        0,
        numberValue(purchaseTotalToAsOf._sum.totalAmount) - netPurchasePayments,
      );
      const totalLiabilities = tradePayable + bankLoan + interestPayable + shippingDeposit;

      const equitySetoranTunai = equityToAsOf
        .filter((entry) => entry.type === 'SETORAN_TUNAI')
        .reduce((total, entry) => total + numberValue(entry.amount), 0);
      const equitySetoranPersediaan = equityToAsOf
        .filter((entry) => entry.type === 'SETORAN_PERSEDIAAN_AWAL')
        .reduce((total, entry) => total + numberValue(entry.amount), 0);
      const equitySetoranAset = equityToAsOf
        .filter((entry) => entry.type === 'SETORAN_ASET')
        .reduce((total, entry) => total + numberValue(entry.amount), 0);
      const equityPrive = equityToAsOf
        .filter((entry) => entry.type === 'PRIVE')
        .reduce((total, entry) => total + numberValue(entry.amount), 0);
      const ownerCapital =
        equitySetoranTunai + equitySetoranPersediaan + equitySetoranAset - equityPrive;

      const cumulativeRevenue =
        cumulativeCustomerPayments.reduce(
          (total, payment) =>
            total +
            (payment.status === 'PAID' ? numberValue(payment.amount) : -numberValue(payment.amount)),
          0,
        ) -
        (shippingToAsOf.received - shippingToAsOf.returned);

      const cumulativeCogs = cumulativePaidOrders.reduce(
        (total, order) => total + numberValue(order.hppAmount),
        0,
      );
      const cumulativeExpenses = cumulativeExpenseRows.reduce(
        (total, expense) => total + expense.amount,
        0,
      );
      const cumulativeDepreciationValue = activeAssetsAsOf.reduce(
        (total, asset) =>
          total +
          accumulatedDepreciation(
            {
              acquisitionDate: asset.acquisitionDate,
              cost: numberValue(asset.cost),
              salvageValue: numberValue(asset.salvageValue),
              usefulLifeMonths: asset.usefulLifeMonths,
              voidedAt: asset.voidedAt,
            },
            dateOnly(asOf),
          ),
        0,
      );
      const cumulativeInterest =
        loanPaymentsToAsOf.reduce(
          (total, payment) => total + numberValue(payment.interestAmount),
          0,
        ) + accruedInterestAt(dateOnly(asOf));
      const cumulativeRevenueWithOther =
        cumulativeRevenue + (numberValue(cumulativeOtherIncome._sum.amount));
      const retainedEarnings =
        cumulativeRevenueWithOther -
        cumulativeCogs -
        cumulativeExpenses -
        cumulativeDepreciationValue -
        cumulativeInterest;

      const totalEquity = ownerCapital + retainedEarnings;
      const totalLiabilitiesAndEquity = totalLiabilities + totalEquity;
      const balanceDifference = totalAssets - totalLiabilitiesAndEquity;
      const isBalanced = Math.abs(balanceDifference) < 0.01;
      const negativeCash = cashAtAsOf < 0;
      const causes: string[] = [];

      if (shippingReceivable > 0) {
        causes.push('Titipan ongkir negatif: ongkir dikembalikan setelah diserahkan ke kurir; tampil sebagai piutang titipan ongkir.');
      }
      if (negativeCash) {
        causes.push('Saldo kas negatif; periksa setoran modal atau data pembayaran.');
      }
      if (legacyDepreciationCount > 0) {
        causes.push(
          'Ada beban penyusutan manual lama; penyusutan kini dihitung dari modul aset tetap.',
        );
      }
      if (openingBalanceToAsOf > 0 && openingEquityAppliedCount === 0) {
        causes.push('Saldo awal persediaan belum di-offset sebagai modal pemilik.');
      }
      if (!isBalanced && causes.length === 0) {
        causes.push('Selisih neraca perlu diperiksa pada data transaksi.');
      }

      const supplierPaymentsGross = periodSupplierPayments.reduce(
        (total, payment) => total + numberValue(payment.amount),
        0,
      );
      const supplierRefunds = periodSupplierRefunds.reduce(
        (total, refund) => total + numberValue(refund.amount),
        0,
      );
      const supplierPayments = supplierPaymentsGross - supplierRefunds;
      const capitalContribution = periodEquityEntries
        .filter((entry) => entry.type === 'SETORAN_TUNAI')
        .reduce((total, entry) => total + numberValue(entry.amount), 0);
      const drawings = periodEquityEntries
        .filter((entry) => entry.type === 'PRIVE')
        .reduce((total, entry) => total + numberValue(entry.amount), 0);
      const receivablesChange = 0;
      const receipts = periodRevenueWithOther - receivablesChange;
      const cashOtherOperating = rent + utilities + otherExpenses;
      const periodShipping = sumShippingFlows(shippingFlows, { from: fromStart, to: toEnd });
      // Titipan ongkir bersih (diterima - dikembalikan) dan serah ke kurir: baris kas terpisah, bukan penjualan atau biaya.
      const shippingReceived = periodShipping.received - periodShipping.returned;
      const operatingTotal =
        receipts +
        shippingReceived -
        periodHandovers -
        supplierPayments -
        rawMaterials -
        salaries -
        cashOtherOperating -
        interestExpense;
      const investingTotal = -cashAssetsPeriod;
      const financingTotal =
        periodLoanDisbursement - periodLoanPrincipal + capitalContribution - drawings;
      const netChange = operatingTotal + investingTotal + financingTotal;
      const openingCash = cashBefore;
      const closingCash = openingCash + netChange;
      const isReconciled = Math.abs(closingCash - cashAtPeriodEnd) < 0.01;

      const notes = [
        'Basis kas: pendapatan diakui saat pembayaran PAID (dikurangi refund REFUNDED pada periode yang sama), beban diakui saat dibayar.',
        'Penyusutan dihitung otomatis dari jadwal aset tetap (garis lurus), bukan dari Expense manual.',
        'Pembayaran ke pemasok adalah pembayaran bersih (PurchasePayment - PurchaseRefund) pada periode.',
        'Beban bunga berasal dari LoanPayment.interestAmount pada periode.',
    'Refund dan pembayaran terlambat diakui pada tanggal tindakan; refund tertaut ke pesanan asal dan mengurangi pendapatan periode berjalan.',
        'Pelepasan/penjualan aset tetap belum didukung.',
        'Jadwal angsuran pinjaman belum tersedia; bagian jatuh tempo <= 12 bulan belum dipisahkan.',
        'Persediaan historis memakai rata-rata tertimbang pergerakan stok sampai tanggal posisi.',
        'Modal pemilik dihitung dari setoran tunai + setoran persediaan awal + setoran aset - prive; laba ditahan memakai laba kumulatif.',
        'Temuan HPP: hppAmount lama tidak diubah; recompute memakai biaya rata-rata saat ini hanya sebagai laporan dampak.',
      ];

      return success({
        meta: {
          from,
          to,
          asOf,
          timezone,
          generatedAt: now.toISOString(),
          periodOngoing: to >= today,
          periodClosed: activePeriodClose
            ? {
                yearMonth: activePeriodClose.yearMonth,
                closedAt: activePeriodClose.closedAt.toISOString(),
              }
            : null,
          reconciliation: latestCashCount
            ? {
                id: latestCashCount.id,
                date: localDateString(latestCashCount.date, timezone),
                difference: numberValue(latestCashCount.difference),
              }
            : null,
          notes,
        },
        income: {
          revenue: {
            beverages: beverageRevenue,
            food: foodRevenue,
            otherIncome: numberValue(periodOtherIncome._sum.amount),
            refundPriorPeriod: priorPeriodRefund,
            total: periodRevenue + (numberValue(periodOtherIncome._sum.amount)),
          },
          cogs,
          grossProfit,
          expenses: {
            salaries,
            rent,
            utilities,
            depreciation,
            other: otherExpenses,
            total: totalOperatingExpenses,
          },
          interestExpense,
          legacyManualDepreciationCount: legacyDepreciationCount,
          zeroHppOrderCount: periodZeroHppOrders.length,
          zeroHppRevenue: periodZeroHppOrders.reduce(
            (total, order) => total + numberValue(order.total) - numberValue(order.shippingAmount),
            0,
          ),
          netProfit,
          grossMargin,
          netMargin,
          expenseDataAvailable: periodExpenses.length > 0 || depreciation > 0,
        },
        balance: !withBalance ? null : {
          asOf,
          assets: {
            current: { cash: cashAtAsOf, inventory, shippingReceivable, total: currentAssets },
            fixed: {
              equipment: equipmentCost,
              accumulatedDepreciation: accumulatedDepreciationToAsOf,
              netBookValue,
              total: netBookValue,
            },
            total: totalAssets,
          },
          liabilities: {
            tradePayable,
            bankLoan,
            shortTerm: scheduleExists ? shortTermLoan : null,
            longTerm: longTermLoan,
            unclassified: unclassifiedLoan,
            interestPayable,
            shippingDeposit,
            currentPortion: scheduleExists ? shortTermLoan : null,
            total: totalLiabilities,
          },
          equity: { ownerCapital, retainedEarnings, total: totalEquity },
          totalLiabilitiesAndEquity,
          isBalanced,
          difference: balanceDifference,
          equityStatus: 'READY',
          causes,
          negativeCash,
          depreciationWarning: legacyDepreciationCount > 0,
          openingBalancePending: openingBalanceToAsOf > 0 && openingEquityAppliedCount === 0,
        },
        cashflow: {
          operating: {
            receipts,
            shippingReceived,
            shippingHandedOver: periodHandovers,
            supplierPayments,
            rawMaterials,
            salaries,
            other: cashOtherOperating,
            interest: interestExpense,
            total: operatingTotal,
          },
          investing: {
            equipmentPurchase: cashAssetsPeriod,
            equipmentSale: 0,
            total: investingTotal,
          },
          financing: {
            debtReceived: periodLoanDisbursement,
            debtPaid: periodLoanPrincipal,
            capitalContribution,
            drawings,
            total: financingTotal,
          },
          netChange,
          openingCash: withBalance ? openingCash : null,
          closingCash: withBalance ? closingCash : null,
          balanceSheetCash: withBalance ? cashAtAsOf : null,
          cashAtPeriodEnd: withBalance ? cashAtPeriodEnd : null,
          isReconciled: withBalance ? isReconciled : null,
          supplierPaymentsAvailable: true,
          receivablesChange,
        },
      });
    },
  );
}
