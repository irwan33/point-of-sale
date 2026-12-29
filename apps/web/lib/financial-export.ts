import type { FinancialReport } from './types';

export interface FinancialExportRow {
  section: string;
  label: string;
  value: string;
}

function money(value: number): string {
  const abs = Math.abs(Math.round(value)).toLocaleString('id-ID');
  return value < 0 ? `(Rp ${abs})` : `Rp ${abs}`;
}

function displayDate(value: string): string {
  const date = new Date(`${value}T00:00:00`);
  if (Number.isNaN(date.getTime())) return value;
  return new Intl.DateTimeFormat('id-ID', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  }).format(date);
}

export function buildFinancialExportHeader(
  report: FinancialReport,
  storeName: string,
): string[] {
  return [
    `Laporan Keuangan - ${storeName}`,
    `Periode: ${displayDate(report.meta.from)} s/d ${displayDate(report.meta.to)}`,
    `Posisi neraca: ${displayDate(report.meta.asOf)}`,
    'Basis: pendapatan dan beban basis kas. HPP berdasarkan pemakaian bahan.',
    ...(report.meta.reconciliation
      ? [
          `Terakhir dicocokkan dengan kas fisik: ${displayDate(report.meta.reconciliation.date)} (selisih ${money(report.meta.reconciliation.difference)})`,
        ]
      : []),
    ...report.meta.notes.map((note) => `Catatan: ${note}`),
  ];
}

export function buildFinancialExportRows(report: FinancialReport): FinancialExportRow[] {
  const rows: FinancialExportRow[] = [];
  const add = (section: string, label: string, value: number | string) => {
    rows.push({
      section,
      label,
      value: typeof value === 'number' ? money(value) : value,
    });
  };

  add('Laba Rugi', 'Pendapatan minuman', report.income.revenue.beverages);
  add('Laba Rugi', 'Pendapatan makanan', report.income.revenue.food);
  if (report.income.revenue.otherIncome !== 0) {
    add('Laba Rugi', 'Pendapatan lain', report.income.revenue.otherIncome);
  }
  add('Laba Rugi', 'Total pendapatan', report.income.revenue.total);
  add('Laba Rugi', 'HPP', report.income.cogs);
  add('Laba Rugi', 'Laba kotor', report.income.grossProfit);
  add('Laba Rugi', 'Gaji', report.income.expenses.salaries);
  add('Laba Rugi', 'Sewa', report.income.expenses.rent);
  add('Laba Rugi', 'Utilitas', report.income.expenses.utilities);
  add('Laba Rugi', 'Penyusutan', report.income.expenses.depreciation);
  add('Laba Rugi', 'Beban lainnya', report.income.expenses.other);
  add('Laba Rugi', 'Total beban operasional', report.income.expenses.total);
  add('Laba Rugi', 'Beban bunga', report.income.interestExpense);
  add('Laba Rugi', 'Laba bersih', report.income.netProfit);
  add('Laba Rugi', 'Margin kotor (%)', `${report.income.grossMargin.toLocaleString('id-ID', { maximumFractionDigits: 1 })}%`);
  add('Laba Rugi', 'Margin bersih (%)', `${report.income.netMargin.toLocaleString('id-ID', { maximumFractionDigits: 1 })}%`);

  // Paket tanpa Neraca (BASIC): bagian Neraca dan saldo kas tidak diekspor.
  const balance = report.balance;
  if (balance) {
    add('Neraca', 'Kas', balance.assets.current.cash);
    add('Neraca', 'Persediaan', balance.assets.current.inventory);
    add('Neraca', 'Total aset lancar', balance.assets.current.total);
    add('Neraca', 'Peralatan (harga perolehan)', balance.assets.fixed.equipment);
    add('Neraca', 'Akumulasi penyusutan', -balance.assets.fixed.accumulatedDepreciation);
    add('Neraca', 'Nilai buku bersih', balance.assets.fixed.netBookValue);
    add('Neraca', 'Total aset', balance.assets.total);
    add('Neraca', 'Utang usaha', balance.liabilities.tradePayable);
    add('Neraca', 'Utang bank', balance.liabilities.bankLoan);
    add('Neraca', 'Bunga terutang', balance.liabilities.interestPayable);
    if (balance.liabilities.shippingDeposit) add('Neraca', 'Titipan ongkir', balance.liabilities.shippingDeposit);
    add('Neraca', 'Total kewajiban', balance.liabilities.total);
    add('Neraca', 'Modal pemilik', balance.equity.ownerCapital);
    add('Neraca', 'Laba ditahan', balance.equity.retainedEarnings);
    add('Neraca', 'Total ekuitas', balance.equity.total);
    add('Neraca', 'Total kewajiban + ekuitas', balance.totalLiabilitiesAndEquity);
    add('Neraca', 'Status', balance.isBalanced ? 'Seimbang' : `Tidak seimbang ${money(balance.difference)}`);
  }

  add('Arus Kas', 'Penerimaan pelanggan', report.cashflow.operating.receipts);
  if (report.cashflow.operating.shippingReceived) add('Arus Kas', 'Titipan ongkir diterima', report.cashflow.operating.shippingReceived);
  if (report.cashflow.operating.shippingHandedOver) add('Arus Kas', 'Serah ongkir ke kurir', -report.cashflow.operating.shippingHandedOver);
  add('Arus Kas', 'Pembayaran pemasok', -report.cashflow.operating.supplierPayments);
  if (report.cashflow.operating.rawMaterials) add('Arus Kas', 'Belanja bahan', -report.cashflow.operating.rawMaterials);
  add('Arus Kas', 'Gaji', -report.cashflow.operating.salaries);
  add('Arus Kas', 'Beban operasional lain', -report.cashflow.operating.other);
  add('Arus Kas', 'Beban bunga', -report.cashflow.operating.interest);
  add('Arus Kas', 'Total arus kas operasi', report.cashflow.operating.total);
  add('Arus Kas', 'Pembelian peralatan', -report.cashflow.investing.equipmentPurchase);
  add('Arus Kas', 'Penjualan peralatan', report.cashflow.investing.equipmentSale);
  add('Arus Kas', 'Total arus kas investasi', report.cashflow.investing.total);
  add('Arus Kas', 'Penerimaan utang', report.cashflow.financing.debtReceived);
  add('Arus Kas', 'Pembayaran utang', -report.cashflow.financing.debtPaid);
  add('Arus Kas', 'Tambahan modal', report.cashflow.financing.capitalContribution);
  add('Arus Kas', 'Prive', -report.cashflow.financing.drawings);
  add('Arus Kas', 'Total arus kas pendanaan', report.cashflow.financing.total);
  add('Arus Kas', 'Kenaikan/penurunan kas', report.cashflow.netChange);
  if (report.cashflow.openingCash !== null) add('Arus Kas', 'Kas awal', report.cashflow.openingCash);
  if (report.cashflow.closingCash !== null) add('Arus Kas', 'Kas akhir', report.cashflow.closingCash);
  if (report.cashflow.balanceSheetCash !== null) add('Arus Kas', 'Kas neraca', report.cashflow.balanceSheetCash);

  return rows;
}

export async function downloadFinancialExcel(report: FinancialReport, storeName: string): Promise<void> {
  const XLSX = await import('xlsx');
  const rows = buildFinancialExportRows(report);
  const sheetRows = [
    ...buildFinancialExportHeader(report, storeName).map((line) => [line, '']),
    ['Bagian', 'Komponen', 'Nilai'],
    ...rows.map((row) => [row.section, row.label, row.value]),
  ];
  const workbook = XLSX.utils.book_new();
  const sheet = XLSX.utils.aoa_to_sheet(sheetRows);
  sheet['!cols'] = [{ wch: 16 }, { wch: 38 }, { wch: 24 }];
  XLSX.utils.book_append_sheet(workbook, sheet, 'Laporan Keuangan');
  XLSX.writeFile(workbook, `laporan-keuangan-${report.meta.asOf}.xlsx`);
}

export async function downloadFinancialPdf(report: FinancialReport, storeName: string): Promise<void> {
  const { jsPDF } = await import('jspdf');
  const doc = new jsPDF({ unit: 'mm', format: 'a4' });
  const margin = 14;
  let y = 18;

  doc.setFontSize(14);
  doc.text(`Laporan Keuangan - ${storeName}`, margin, y);
  y += 7;
  doc.setFontSize(8);

  for (const line of buildFinancialExportHeader(report, storeName).slice(1)) {
    const wrapped = doc.splitTextToSize(line, 180);
    doc.text(wrapped, margin, y);
    y += wrapped.length * 4;
    if (y > 270) {
      doc.addPage();
      y = 18;
    }
  }

  y += 3;
  let currentSection = '';
  for (const row of buildFinancialExportRows(report)) {
    if (row.section !== currentSection) {
      currentSection = row.section;
      y += 3;
      doc.setFontSize(10);
      doc.text(currentSection, margin, y);
      y += 5;
      doc.setFontSize(8);
    }
    doc.text(row.label, margin, y);
    doc.text(row.value, 196, y, { align: 'right' });
    y += 4.5;
    if (y > 280) {
      doc.addPage();
      y = 18;
    }
  }

  doc.save(`laporan-keuangan-${report.meta.asOf}.pdf`);
}
