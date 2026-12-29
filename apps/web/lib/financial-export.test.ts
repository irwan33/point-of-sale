import { describe, expect, it } from 'vitest';

import type { FinancialReport } from './types';
import { buildFinancialExportRows } from './financial-export';

const report: FinancialReport = {
  meta: {
    from: '2026-11-01',
    to: '2026-11-16',
    asOf: '2026-11-16',
    timezone: 'WIB',
    generatedAt: '2026-11-16T00:00:00.000Z',
    periodOngoing: true,
    reconciliation: null,
    periodClosed: null,
    notes: ['Catatan uji'],
  },
  income: {
    revenue: {
      beverages: 303_000,
      food: 0,
      otherIncome: 0,
      refundPriorPeriod: 0,
      total: 303_000,
    },
    cogs: 44_040,
    grossProfit: 258_960,
    expenses: {
      salaries: 150_000,
      rent: 100_000,
      utilities: 30_000,
      depreciation: 100_000,
      other: 0,
      total: 380_000,
    },
    interestExpense: 10_000,
    legacyManualDepreciationCount: 0,
    zeroHppOrderCount: 0,
    zeroHppRevenue: 0,
    netProfit: -131_040,
    grossMargin: 85.5,
    netMargin: -43.2,
    expenseDataAvailable: true,
  },
  balance: {
    asOf: '2026-11-16',
    assets: {
      current: { cash: 83_000, inventory: 473_910, total: 556_910 },
      fixed: {
        equipment: 1_200_000,
        accumulatedDepreciation: 100_000,
        netBookValue: 1_100_000,
        total: 1_100_000,
      },
      total: 1_656_910,
    },
    liabilities: {
      tradePayable: 120_000,
      bankLoan: 900_000,
      shortTerm: 0,
      longTerm: 900_000,
      unclassified: 0,
      interestPayable: 0,
      shippingDeposit: 0,
      currentPortion: null,
      total: 1_020_000,
    },
    equity: { ownerCapital: 767_950, retainedEarnings: -131_040, total: 636_910 },
    totalLiabilitiesAndEquity: 1_656_910,
    isBalanced: true,
    difference: 0,
    equityStatus: 'READY',
    causes: [],
    negativeCash: false,
    depreciationWarning: false,
    openingBalancePending: false,
  },
  cashflow: {
    operating: {
      receipts: 303_000,
      shippingReceived: 0,
      shippingHandedOver: 0,
      supplierPayments: 80_000,
      rawMaterials: 0,
      salaries: 150_000,
      other: 130_000,
      interest: 10_000,
      total: -67_000,
    },
    investing: { equipmentPurchase: 1_200_000, equipmentSale: 0, total: -1_200_000 },
    financing: {
      debtReceived: 1_000_000,
      debtPaid: 100_000,
      capitalContribution: 500_000,
      drawings: 50_000,
      total: 1_350_000,
    },
    netChange: 83_000,
    openingCash: 0,
    closingCash: 83_000,
    balanceSheetCash: 83_000,
    cashAtPeriodEnd: 83_000,
    isReconciled: true,
    supplierPaymentsAvailable: true,
    receivablesChange: 0,
  },
};

describe('financial export rows', () => {
  it('memakai angka yang sama dengan layar', () => {
    const rows = buildFinancialExportRows(report);
    const find = (section: string, label: string) =>
      rows.find((row) => row.section === section && row.label === label)?.value;

    expect(find('Laba Rugi', 'Total pendapatan')).toBe('Rp 303.000');
    expect(find('Laba Rugi', 'Laba bersih')).toBe('(Rp 131.040)');
    expect(find('Neraca', 'Kas')).toBe('Rp 83.000');
    expect(find('Neraca', 'Peralatan (harga perolehan)')).toBe('Rp 1.200.000');
    expect(find('Neraca', 'Total aset')).toBe('Rp 1.656.910');
    expect(find('Arus Kas', 'Pembelian peralatan')).toBe('(Rp 1.200.000)');
    expect(find('Arus Kas', 'Kas akhir')).toBe('Rp 83.000');
  });
});
