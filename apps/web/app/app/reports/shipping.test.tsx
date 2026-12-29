import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { ToastProvider } from '@pos/ui';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';

const apiFetch = vi.hoisted(() => vi.fn());

vi.mock('@/lib/api', async () => {
  const original = (await vi.importActual('@/lib/api')) as Record<string, unknown>;
  return { ...original, apiFetch: (...args: unknown[]) => apiFetch(...args) };
});
const auth = vi.hoisted(() => ({
  staff: { role: 'OWNER', name: 'Pemilik', permissions: [] as string[] },
}));
vi.mock('@/components/providers/auth-provider', () => ({ useAuth: () => auth }));

import ReportsPage from './page';

const OWNER = ['view_reports', 'view_daily_closing', 'manage_cash_counts', 'record_shipping_handover'];
const CASHIER = ['manage_orders', 'view_daily_closing', 'record_shipping_handover'];

const closing = { date: '2026-12-15', totalAmount: 0, transactions: 0, unpaidCount: 0, firstOrderAt: null, items: 0, adjustment: 0, methods: [], rows: [] };
// P-011b kriteria 6: diterima 40.000, dikembalikan 10.000, diserahkan 20.000, saldo akhir 10.000.
const report = {
  from: '2026-12-01',
  to: '2026-12-15',
  openingBalance: 0,
  received: 40_000,
  returned: 10_000,
  handedOver: 20_000,
  closingBalance: 10_000,
  orderCount: 4,
  days: [{ date: '2026-12-15', received: 40_000, returned: 10_000, handedOver: 20_000, orderCount: 4 }],
};
const handover = {
  id: 'h1',
  date: '2026-12-15',
  amount: 20_000,
  note: 'Kurir Andi',
  createdByName: 'Kasir',
  createdAt: '2026-12-15T10:00:00.000Z',
  voidedAt: null,
  voidReason: null,
  voidedByName: null,
};

function renderPage(permissions: string[], role = 'OWNER') {
  auth.staff = { role, name: 'Staf', permissions };
  apiFetch.mockImplementation((path: string) => {
    if (path.startsWith('/reports/daily-closing')) return Promise.resolve(closing);
    if (path.startsWith('/reports/shipping')) return Promise.resolve(report);
    if (path.startsWith('/shipping-handovers')) return Promise.resolve(path.includes('?') ? [handover] : handover);
    return Promise.resolve({ name: 'Toko', settings: { outletClosed: false } });
  });
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } })}>
      <ToastProvider>
        <ReportsPage />
      </ToastProvider>
    </QueryClientProvider>,
  );
}

function posted(path: string) {
  return apiFetch.mock.calls.find(([p, init]) => p === path && (init as { method?: string })?.method === 'POST')?.[1] as
    | { body: Record<string, unknown> }
    | undefined;
}

afterEach(() => {
  cleanup();
  apiFetch.mockReset();
});

describe('Serah ongkir ke kurir (P-011b)', () => {
  it.each(['0', '12.500,5', '12rb', '-1', ''])('jumlah "%s" ditolak dengan pesan dan tidak dikirim', async (value) => {
    renderPage(CASHIER, 'CASHIER');
    fireEvent.change(await screen.findByLabelText('Jumlah (Rp)'), { target: { value } });
    fireEvent.click(screen.getByRole('button', { name: 'Simpan' }));
    expect(await screen.findByText('Jumlah serah ongkir harus Rupiah bulat lebih dari 0')).toBeInTheDocument();
    expect(posted('/shipping-handovers')).toBeUndefined();
  });

  it('kasir mencatat "12.000" dengan tanggal dan catatan; tidak melihat laporan ongkir', async () => {
    renderPage(CASHIER, 'CASHIER');
    fireEvent.change(await screen.findByLabelText('Jumlah (Rp)'), { target: { value: '12.000' } });
    fireEvent.change(screen.getByLabelText('Tanggal'), { target: { value: '2026-12-15' } });
    fireEvent.change(screen.getByLabelText('Catatan (nama kurir)'), { target: { value: ' Kurir Andi ' } });
    fireEvent.click(screen.getByRole('button', { name: 'Simpan' }));
    await waitFor(() =>
      expect(posted('/shipping-handovers')?.body).toEqual({ date: '2026-12-15', amount: 12_000, note: 'Kurir Andi' }),
    );
    expect(screen.queryByRole('button', { name: 'Laporan ongkir' })).toBeNull();
  });

  it('tanggal masa depan ditolak', async () => {
    renderPage(CASHIER, 'CASHIER');
    fireEvent.change(await screen.findByLabelText('Jumlah (Rp)'), { target: { value: '5000' } });
    fireEvent.change(screen.getByLabelText('Tanggal'), { target: { value: '2999-01-01' } });
    fireEvent.click(screen.getByRole('button', { name: 'Simpan' }));
    expect(screen.getByText('Tanggal tidak boleh di masa depan')).toBeInTheDocument();
    expect(posted('/shipping-handovers')).toBeUndefined();
  });

  it('tanpa izin serah (dapur) formulir tidak tampil', async () => {
    renderPage(['view_daily_closing'], 'KITCHEN');
    await waitFor(() => expect(apiFetch).toHaveBeenCalledWith(expect.stringContaining('/reports/daily-closing')));
    expect(screen.queryByLabelText('Jumlah (Rp)')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Laporan ongkir' })).toBeNull();
  });
});

describe('Laporan ongkir (P-011b)', () => {
  it('pemilik melihat 40.000/10.000/20.000/10.000 dan membatalkan serah dengan alasan', async () => {
    renderPage(OWNER);
    fireEvent.click(await screen.findByRole('button', { name: 'Laporan ongkir' }));
    const kpi = (label: string) => screen.getByText(label, { selector: 'small' }).parentElement!;
    await screen.findByText('Saldo akhir', { selector: 'small' });
    expect(kpi('Saldo awal')).toHaveTextContent(/Rp\s?0$/);
    expect(kpi('Diterima')).toHaveTextContent(/Rp\s?40\.000/);
    expect(kpi('Dikembalikan')).toHaveTextContent(/Rp\s?10\.000/);
    expect(kpi('Diserahkan')).toHaveTextContent(/Rp\s?20\.000/);
    expect(kpi('Saldo akhir')).toHaveTextContent(/Rp\s?10\.000/);
    expect(kpi('Pesanan berongkir')).toHaveTextContent('4');
    expect(screen.getByText('2026-12-15', { selector: 'td' })).toBeInTheDocument();

    fireEvent.click(await screen.findByRole('button', { name: 'Batalkan' }));
    const dialog = await screen.findByRole('dialog', { name: 'Batalkan serah ongkir' });
    const confirm = within(dialog).getByRole('button', { name: 'Batalkan serah' });
    expect(confirm).toBeDisabled();
    fireEvent.change(within(dialog).getByLabelText('Alasan (wajib)'), { target: { value: 'Salah catat' } });
    fireEvent.click(confirm);
    await waitFor(() => expect(posted('/shipping-handovers/h1/void')?.body).toEqual({ reason: 'Salah catat' }));
  });
});
