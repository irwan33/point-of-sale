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
  staff: {
    role: 'OWNER',
    name: 'Pemilik',
    permissions: ['view_reports', 'view_daily_closing', 'manage_cash_counts'],
  },
}));
vi.mock('@/components/providers/auth-provider', () => ({ useAuth: () => auth }));

import ReportsPage from './page';

// Bentuk GET /store yang relevan: halaman Laporan selalu membaca status outlet dari settings.
const store = {
  name: 'Warkop Ujo',
  address: 'Jl. RE Martadinata 17',
  city: 'Purwakarta',
  phone: '0822',
  settings: { outletClosed: false },
};

const closing = {
  date: '2026-12-15',
  totalAmount: 90_000,
  transactions: 3,
  unpaidCount: 1,
  firstOrderAt: '2026-12-15T02:52:00.000Z',
  items: 6,
  adjustment: 0,
  methods: [
    { method: 'QRIS', label: 'QRIS', amount: 60_000, items: 4, transactions: 2 },
    { method: 'CASH', label: 'Tunai', amount: 30_000, items: 2, transactions: 1 },
    { method: 'CARD', label: 'Kartu', amount: 0, items: 0, transactions: 0 },
  ],
  rows: [
    {
      name: 'Kopi Susu Ujo',
      category: 'Kopi',
      unitPrice: 15_000,
      imageUrl: '',
      quantity: 6,
      subtotal: 90_000,
      cells: {
        QRIS: { amount: 60_000, quantity: 4 },
        CASH: { amount: 30_000, quantity: 2 },
        CARD: { amount: 0, quantity: 0 },
      },
    },
    {
      name: 'Butter Croissant',
      category: 'Makanan',
      unitPrice: 22_000,
      imageUrl: '',
      quantity: 0,
      subtotal: 0,
      cells: {
        QRIS: { amount: 0, quantity: 0 },
        CASH: { amount: 0, quantity: 0 },
        CARD: { amount: 0, quantity: 0 },
      },
    },
  ],
};

afterEach(() => {
  cleanup();
  apiFetch.mockReset();
});

describe('Closing harian', () => {
  it('menghitung tunai diharapkan, selisih laci, filter metode, lalu menyimpan ke pencocokan kas', async () => {
    apiFetch.mockImplementation((path: string) =>
      Promise.resolve(path.startsWith('/reports/daily-closing') ? closing : store),
    );
    render(
      <QueryClientProvider
        client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}
      >
        <ToastProvider>
          <ReportsPage />
        </ToastProvider>
      </QueryClientProvider>,
    );

    await screen.findAllByText('Kopi Susu Ujo');
    fireEvent.change(screen.getByLabelText('Modal awal laci'), { target: { value: '300000' } });
    expect(screen.getByText('Tunai diharapkan di laci').nextSibling?.textContent).toMatch(
      /330\.000/,
    );
    fireEvent.change(screen.getByLabelText('Hitung tunai aktual'), { target: { value: '325000' } });
    expect(screen.getByText(/^Kurang Rp/).textContent).toMatch(/5\.000$/);

    // Satu baris per item per metode: Kopi Susu Ujo QRIS (4) dan Tunai (2); Kartu tanpa penjualan tidak tampil.
    expect(screen.getAllByText('Kopi Susu Ujo')).toHaveLength(2);
    expect(screen.getByText('2 entri')).toBeTruthy();
    expect(screen.getByText('6 pcs')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Makanan' }));
    expect(screen.queryByText('Kopi Susu Ujo')).toBeNull();
    expect(screen.getByText('0 entri')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Kopi' }));
    expect(screen.getAllByText('Kopi Susu Ujo')).toHaveLength(2);

    fireEvent.click(screen.getByRole('button', { name: /Simpan Closing Harian/ }));
    await vi.waitFor(() =>
      expect(apiFetch).toHaveBeenCalledWith(
        '/cash-counts',
        expect.objectContaining({ method: 'POST' }),
      ),
    );
    const body = JSON.parse(apiFetch.mock.calls.find(([path]) => path === '/cash-counts')![1].body);
    expect(body).toMatchObject({ source: 'LACI_KASIR', countedAmount: 325_000 });
  });

  it('Cetak Rekap menampilkan struk Laporan Tutup Kasir dengan penerimaan per metode dan produk terjual', async () => {
    apiFetch.mockImplementation((path: string) =>
      Promise.resolve(
        path.startsWith('/reports/daily-closing') ? closing : store,
      ),
    );
    render(
      <QueryClientProvider
        client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}
      >
        <ToastProvider>
          <ReportsPage />
        </ToastProvider>
      </QueryClientProvider>,
    );
    await screen.findAllByText('Kopi Susu Ujo');
    fireEvent.change(screen.getByLabelText('Hitung tunai aktual'), { target: { value: '20000' } });
    fireEvent.click(screen.getByRole('button', { name: /Cetak Rekap/ }));

    const receipt = document.querySelector('.print-receipt') as HTMLElement;
    expect(receipt).toBeTruthy();
    await vi.waitFor(() => expect(receipt.textContent).toContain('Warkop Ujo'));
    const text = receipt.textContent ?? '';
    expect(text).toContain('TRANSAKSI PENJUALAN');
    expect(text).toContain('Total Penerimaan90.000');
    expect(text).toContain('Transaksi Belum Terbayar1');
    expect(text).toContain('Total Tunai Sistem30.000');
    expect(text).toContain('Selisih(10.000)');
    expect(text).toContain('PENJUALAN MENU');
    expect(text).toContain('[KOPI]6');
    expect(text).toContain('Kopi Susu Ujo6');
  });

  it('kasir melihat closing harian tanpa Simpan dan tanpa laporan periode', async () => {
    const owner = auth.staff;
    auth.staff = {
      role: 'CASHIER',
      name: 'Kasir',
      permissions: ['manage_orders', 'view_daily_closing'],
    };
    apiFetch.mockImplementation((path: string) =>
      Promise.resolve(path.startsWith('/reports/daily-closing') ? closing : store),
    );
    render(
      <QueryClientProvider
        client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}
      >
        <ToastProvider>
          <ReportsPage />
        </ToastProvider>
      </QueryClientProvider>,
    );
    await screen.findAllByText('Kopi Susu Ujo');
    expect(screen.getByRole('button', { name: /Cetak Rekap/ })).toBeTruthy();
    expect(screen.queryByRole('button', { name: /Simpan Closing Harian/ })).toBeNull();
    expect(screen.queryByRole('button', { name: /Laporan periode/ })).toBeNull();
    auth.staff = owner;
  });

  it('Tutup Outlet meminta konfirmasi lalu PATCH /store/outlet; saat tutup tampil Buka Outlet dan banner', async () => {
    const owner = auth.staff;
    auth.staff = { ...owner, permissions: [...owner.permissions, 'toggle_outlet'] };
    let current = store;
    apiFetch.mockImplementation((path: string, init?: { method?: string }) => {
      if (path === '/store/outlet' && init?.method === 'PATCH') {
        current = { ...store, settings: { outletClosed: true } };
        return Promise.resolve(current);
      }
      return Promise.resolve(path.startsWith('/reports/daily-closing') ? closing : current);
    });
    render(
      <QueryClientProvider
        client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}
      >
        <ToastProvider>
          <ReportsPage />
        </ToastProvider>
      </QueryClientProvider>,
    );

    fireEvent.click(await screen.findByRole('button', { name: /Tutup Outlet/ }));
    const dialog = await screen.findByRole('dialog', { name: 'Tutup outlet?' });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Tutup Outlet' }));

    await waitFor(() =>
      expect(apiFetch).toHaveBeenCalledWith('/store/outlet', { method: 'PATCH', body: { open: false } }),
    );
    expect(await screen.findByRole('button', { name: /Buka Outlet/ })).toBeTruthy();
    expect(screen.getByText(/Outlet sedang tutup/)).toBeTruthy();
    auth.staff = owner;
  });

  it('tanpa izin toggle_outlet tombol Buka/Tutup Outlet tidak tampil', async () => {
    apiFetch.mockImplementation((path: string) =>
      Promise.resolve(path.startsWith('/reports/daily-closing') ? closing : store),
    );
    render(
      <QueryClientProvider
        client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}
      >
        <ToastProvider>
          <ReportsPage />
        </ToastProvider>
      </QueryClientProvider>,
    );
    await screen.findAllByText('Kopi Susu Ujo');
    expect(screen.queryByRole('button', { name: /Tutup Outlet|Buka Outlet/ })).toBeNull();
  });
});
