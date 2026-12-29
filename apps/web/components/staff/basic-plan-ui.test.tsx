import { FEATURE_CODES } from '@pos/shared';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { ToastProvider } from '@pos/ui';

const apiFetch = vi.hoisted(() => vi.fn());

vi.mock('@/lib/api', async () => {
  const original = (await vi.importActual('@/lib/api')) as Record<string, unknown>;
  return { ...original, apiFetch: (...args: unknown[]) => apiFetch(...args) };
});

// Kasir memakai useRouter untuk mode tambah pesanan; di tes tidak ada app router.
vi.mock('next/navigation', async () => ({
  ...((await vi.importActual('next/navigation')) as Record<string, unknown>),
  useRouter: () => ({ push: vi.fn(), replace: vi.fn() }),
}));
vi.mock('@/components/providers/auth-provider', () => ({
  useAuth: () => ({
    staff: { id: 'staff-1', name: 'Pemilik', role: 'OWNER', permissions: ['view_reports', 'manage_products'] },
  }),
}));

import FinancePage from '@/app/app/finance/page';
import PosPage from '@/app/app/pos/page';
import ProductsPage from '@/app/app/products/page';
import { OnboardingCard } from '@/components/staff/onboarding-card';

function entitlements(features: readonly string[]) {
  return {
    tenantId: 't1',
    tenantName: 'Usaha',
    tenantSlug: 'usaha',
    status: 'TRIAL',
    plan: { id: 'p1', code: 'BASIC', name: 'Basic', price: 50000, maxOutlets: 1, maxStaff: null, maxProducts: null, features },
    features: Object.fromEntries(FEATURE_CODES.map((code) => [code, features.includes(code)])),
    limits: { outlets: 1, staff: null, products: null },
    usage: { outlets: 1, staff: 1, products: 1 },
    endsAt: null,
    graceEndsAt: null,
    suspendedAt: null,
    terminatedAt: null,
    deleteAfter: null,
  };
}
const BASIC = entitlements(['kds']);
const EXPERT = entitlements(FEATURE_CODES);

const product = {
  id: 'prod-1',
  name: 'Kopi susu',
  description: '',
  category: { id: 'cat-1', name: 'Kopi' },
  price: 20000,
  imageUrl: '',
  isTracked: false,
  isActive: true,
  costPrice: null,
  publishedChannels: { POS: true, QR: true, WEB: true },
  recipe: [],
  modifiers: [],
  hpp: null,
  marginPercent: null,
  capacity: null,
  stockStatus: 'AVAILABLE',
  limitingIngredient: null,
  createdAt: '2026-12-01T00:00:00.000Z',
  updatedAt: '2026-12-01T00:00:00.000Z',
};

const report = {
  meta: { from: '2026-12-01', to: '2026-12-04', asOf: '2026-12-04', timezone: 'WIB', generatedAt: '', periodOngoing: true, periodClosed: null, reconciliation: null, notes: [] },
  income: {
    revenue: { beverages: 100000, food: 0, otherIncome: 0, refundPriorPeriod: 0, total: 100000 },
    cogs: 30000,
    grossProfit: 70000,
    expenses: { salaries: 10000, rent: 0, utilities: 0, depreciation: 0, other: 0, total: 10000 },
    interestExpense: 0,
    legacyManualDepreciationCount: 0,
    zeroHppOrderCount: 0,
    zeroHppRevenue: 0,
    netProfit: 60000,
    grossMargin: 70,
    netMargin: 60,
    expenseDataAvailable: true,
  },
  balance: null,
  cashflow: {
    operating: { receipts: 100000, supplierPayments: 0, rawMaterials: 25000, salaries: 10000, other: 0, interest: 0, total: 65000 },
    investing: { equipmentPurchase: 0, equipmentSale: 0, total: 0 },
    financing: { debtReceived: 0, debtPaid: 0, capitalContribution: 0, drawings: 0, total: 0 },
    netChange: 65000,
    openingCash: null,
    closingCash: null,
    balanceSheetCash: null,
    cashAtPeriodEnd: null,
    isReconciled: null,
    supplierPaymentsAvailable: true,
    receivablesChange: 0,
  },
};

const GATED = /\/(ingredients|stock-movements|modifiers|tables|service-requests|suppliers|purchases|cash-counts|period-closes|fixed-assets|loans|equity|audit-logs|dashboard\/businesses)|\/reports\/(waste|ingredient|stock|hpp)|\/(hpp|recipe|capacity)$|asOf=/;

function mockApi(ent: unknown) {
  apiFetch.mockImplementation((path: string) => {
    if (path === '/entitlements') return Promise.resolve(ent);
    if (path === '/store') return Promise.resolve({ id: 's1', name: 'Usaha', settings: { paymentMethods: { CASH: true, QRIS: true, CARD: true, UNPAID: true } }, operatingStatus: { isOpen: true, todayCloseTime: '22:00' } });
    if (path.startsWith('/products')) return Promise.resolve([product]);
    if (path.startsWith('/categories')) return Promise.resolve([{ id: 'cat-1', name: 'Kopi' }]);
    if (path.startsWith('/reports/financial')) return Promise.resolve(report);
    if (path.startsWith('/expenses')) return Promise.resolve({ items: [], totals: [] });
    return Promise.resolve([]);
  });
}

function calledPaths(): string[] {
  return apiFetch.mock.calls.map(([path]) => String(path));
}

function renderPage(node: React.ReactNode) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <ToastProvider>{node}</ToastProvider>
    </QueryClientProvider>,
  );
}

afterEach(() => {
  cleanup();
  apiFetch.mockReset();
});

describe('BASIC di dashboard: menu dan endpoint di luar paket tidak dipanggil', () => {
  it('Kasir: tanpa pemilih modifier dan tanpa panggilan endpoint stok, meja, atau modifier', async () => {
    mockApi(BASIC);
    renderPage(<PosPage />);
    fireEvent.click(await screen.findByText('Kopi susu'));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    await waitFor(() => expect(calledPaths()).toContain('/entitlements'));
    expect(calledPaths().filter((path) => GATED.test(path))).toEqual([]);
  });

  it('Produk: kolom HPP manual dan tombol Edit (pengganti tombol HPP); tanpa tombol Resep dan tanpa panggilan bahan', async () => {
    mockApi(BASIC);
    renderPage(<ProductsPage />);
    expect(await screen.findByText('Belum diisi')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /^Edit / })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'HPP' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Resep' })).not.toBeInTheDocument();
    expect(screen.queryByText('QR')).not.toBeInTheDocument();
    expect(calledPaths().filter((path) => GATED.test(path))).toEqual([]);
  });

  it('Keuangan: Laba Rugi dan Arus Kas saja; tanpa Neraca, sub-modul lanjutan, dan saldo kas', async () => {
    mockApi(BASIC);
    renderPage(<FinancePage />);
    expect(await screen.findByText('Laba Rugi')).toBeInTheDocument();
    expect(screen.queryByText('Neraca')).not.toBeInTheDocument();
    for (const label of ['Tutup Periode', 'Kas Fisik', 'Audit Biaya', 'Aset Tetap', 'Utang', 'Modal & Prive', 'Kelola Pembelian']) {
      expect(screen.queryByText(label)).not.toBeInTheDocument();
    }
    expect(screen.getByText('Kelola Beban')).toBeInTheDocument();
    fireEvent.click(screen.getByText('Arus Kas'));
    expect(await screen.findByText('Belanja bahan')).toBeInTheDocument();
    expect(screen.queryByText('Kas awal')).not.toBeInTheDocument();
    expect(calledPaths().filter((path) => GATED.test(path))).toEqual([]);
  });

  it('Arus Kas: titipan ongkir diterima dan serah ongkir ke kurir tampil sebagai baris terpisah (P-011b)', async () => {
    mockApi(BASIC);
    const operating = { ...report.cashflow.operating, shippingReceived: 12000, shippingHandedOver: 5000 };
    apiFetch.mockImplementation((path: string) =>
      path.startsWith('/reports/financial')
        ? Promise.resolve({ ...report, cashflow: { ...report.cashflow, operating } })
        : path === '/entitlements'
          ? Promise.resolve(BASIC)
          : Promise.resolve([]),
    );
    renderPage(<FinancePage />);
    fireEvent.click(await screen.findByText('Arus Kas'));
    expect((await screen.findByText('Titipan ongkir diterima')).closest('tr')).toHaveTextContent(/Rp\s?12\.000/);
    expect(screen.getByText('Serah ongkir ke kurir').closest('tr')).toHaveTextContent(/\(Rp\s?5\.000\)/);
  });

  it('Expert: Keuangan tetap punya Neraca dan semua sub-modul', async () => {
    mockApi(EXPERT);
    renderPage(<FinancePage />);
    expect(await screen.findByText('Neraca')).toBeInTheDocument();
    for (const label of ['Tutup Periode', 'Kas Fisik', 'Audit Biaya', 'Aset Tetap', 'Utang', 'Modal & Prive', 'Kelola Pembelian']) {
      expect(screen.getByText(label)).toBeInTheDocument();
    }
  });

  it('Onboarding BASIC: kategori, menu, HPP, biaya; Expert: bahan, menu, resep, stok awal', async () => {
    mockApi(BASIC);
    renderPage(<OnboardingCard />);
    expect(await screen.findByTestId('onboarding-card')).toHaveAttribute('data-plan', 'basic');
    expect(screen.getByText('1. Buat kategori')).toBeInTheDocument();
    expect(screen.getByText('3. Isi HPP menu')).toBeInTheDocument();
    expect(screen.getByText('4. Catat biaya operasional')).toBeInTheDocument();
    expect(calledPaths().filter((path) => GATED.test(path))).toEqual([]);
    cleanup();

    mockApi(EXPERT);
    renderPage(<OnboardingCard />);
    expect(await screen.findByTestId('onboarding-card')).toHaveAttribute('data-plan', 'expert');
    expect(screen.getByText('1. Tambah bahan')).toBeInTheDocument();
    expect(screen.getByText('3. Isi resep')).toBeInTheDocument();
    expect(screen.getByText('4. Catat stok awal')).toBeInTheDocument();
  });
});
