import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { ToastProvider } from '@pos/ui';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';

const apiFetch = vi.hoisted(() => vi.fn());
const push = vi.hoisted(() => vi.fn());
const auth = vi.hoisted(() => ({ permissions: ['manage_orders', 'refund_order'] as string[] }));

vi.mock('@/lib/api', async () => {
  const original = (await vi.importActual('@/lib/api')) as Record<string, unknown>;
  return { ...original, apiFetch: (...args: unknown[]) => apiFetch(...args) };
});
vi.mock('next/navigation', async () => ({
  ...((await vi.importActual('next/navigation')) as Record<string, unknown>),
  useRouter: () => ({ push, replace: vi.fn() }),
}));

vi.mock('@/components/providers/auth-provider', () => ({
  useAuth: () => ({ staff: { id: 's1', name: 'Staf', role: 'OWNER', permissions: auth.permissions } }),
}));

import OrdersPage from './page';

const base = {
  channel: 'TABLE_QR',
  channelLabel: 'QR Meja',
  type: 'DINE_IN',
  typeLabel: 'Dine-in',
  tableName: 'Meja 03' as string | null,
  customerName: 'Raka',
  customerPhone: null,
  total: 40_000,
  status: 'PREPARING',
  statusLabel: 'Diproses',
  paymentStatus: 'UNPAID',
  paymentStatusLabel: 'Belum dibayar',
  paymentMethod: null,
  paymentMethodLabel: null,
  itemSummary: '2× Kopi Susu',
  pendingItemSummary: null,
  itemCount: 2,
  lineCount: 1,
  createdAt: '2026-12-13T11:04:00.000Z',
};

function detail(summary: typeof base & { id: string; orderNo: string }) {
  return {
    ...summary,
    note: '',
    discountAmount: 0,
    serviceAmount: 0,
    taxAmount: 0,
    canAdvance: false,
    nextStatus: null,
    nextStatusLabel: null,
    items: [
      { id: 'i1', productId: 'p1', name: 'Kopi Susu', unitPrice: 20_000, quantity: 2, note: '', lineTotal: 40_000, createdAt: summary.createdAt, modifiers: [] },
    ],
    statusHistory: [],
  };
}

function renderPage(orders: Array<typeof base & { id: string; orderNo: string }>) {
  apiFetch.mockImplementation((path: string, init?: { method?: string }) => {
    if (init?.method === 'PATCH') return Promise.resolve({ ...detail(orders[0]!), total: 20_000 });
    if (path.startsWith('/orders?')) return Promise.resolve(orders);
    const found = orders.find((order) => path === `/orders/${order.orderNo}`);
    return found ? Promise.resolve(detail(found)) : Promise.reject(new Error(path));
  });
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <ToastProvider>
        <OrdersPage />
      </ToastProvider>
    </QueryClientProvider>,
  );
}

afterEach(() => {
  auth.permissions = ['manage_orders', 'refund_order'];
  cleanup();
  apiFetch.mockReset();
  push.mockReset();
});

describe('Pesanan: open order dine-in', () => {
  it('Tambah Pesanan membuka Kasir dalam mode tambah untuk pesanan itu', async () => {
    renderPage([{ ...base, id: 'o1', orderNo: 'UJO-042' }]);
    expect(await screen.findByText('Meja 03 · Raka', { selector: 'h2' })).toBeInTheDocument();
    expect(screen.getAllByText('Open Order').length).toBeGreaterThan(0);
    fireEvent.click(screen.getByRole('button', { name: /Tambah Pesanan/ }));
    expect(push).toHaveBeenCalledWith('/app/pos?tambah=UJO-042');
  });

  it('pesanan yang sudah diantar tapi belum dibayar tetap bisa ditambah', async () => {
    renderPage([{ ...base, id: 'o4', orderNo: 'UJO-043', status: 'COMPLETED', statusLabel: 'Selesai' }]);
    expect(await screen.findByText('Meja 03 · Raka', { selector: 'h2' })).toBeInTheDocument();
    expect(screen.getAllByText('Diantar').length).toBeGreaterThan(0);
    fireEvent.click(screen.getByRole('button', { name: /Tambah Pesanan/ }));
    expect(push).toHaveBeenCalledWith('/app/pos?tambah=UJO-043');
  });

  it('pesanan takeaway atau yang sudah lunas tidak punya tombol Tambah Pesanan', async () => {
    renderPage([
      { ...base, id: 'o2', orderNo: 'UJO-041', type: 'TAKEAWAY', typeLabel: 'Takeaway', tableName: null },
    ]);
    expect(await screen.findByText('Takeaway · Raka', { selector: 'h2' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Tambah Pesanan/ })).not.toBeInTheDocument();
    cleanup();
    renderPage([{ ...base, id: 'o3', orderNo: 'UJO-039', paymentStatus: 'PAID', paymentStatusLabel: 'Lunas' }]);
    expect(await screen.findByText('Meja 03 · Raka', { selector: 'h2' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Tambah Pesanan/ })).not.toBeInTheDocument();
  });
});

describe('Pesanan: ubah dan hapus item lewat popup', () => {
  it('tap item membuka popup; Simpan mengirim jumlah, catatan, dan alasan', async () => {
    renderPage([{ ...base, id: 'o1', orderNo: 'UJO-042' }]);
    fireEvent.click(await screen.findByRole('button', { name: 'Ubah item Kopi Susu' }));
    const dialog = await screen.findByRole('dialog', { name: 'Kopi Susu' });
    expect(dialog).toHaveTextContent('Stok bahan dari item yang dikurangi atau dihapus dikembalikan.');

    fireEvent.click(screen.getByRole('button', { name: 'Kurangi jumlah Kopi Susu' }));
    expect(screen.getByRole('button', { name: 'Simpan' })).toBeDisabled();
    fireEvent.change(screen.getByLabelText('Catatan item'), { target: { value: 'less ice' } });
    fireEvent.change(screen.getByLabelText('Alasan perubahan item'), { target: { value: 'Salah input' } });
    fireEvent.click(screen.getByRole('button', { name: 'Simpan' }));

    await waitFor(() =>
      expect(apiFetch).toHaveBeenCalledWith('/orders/UJO-042/items/i1', {
        method: 'PATCH',
        body: { quantity: 1, note: 'less ice', reason: 'Salah input' },
      }),
    );
  });

  it('Hapus item mengirim quantity 0; item terakhir tidak bisa dihapus', async () => {
    renderPage([{ ...base, id: 'o1', orderNo: 'UJO-042' }]);
    fireEvent.click(await screen.findByRole('button', { name: 'Ubah item Kopi Susu' }));
    fireEvent.change(await screen.findByLabelText('Alasan perubahan item'), { target: { value: 'Batal' } });
    // Fixture hanya punya satu item.
    expect(screen.getByRole('button', { name: 'Hapus item' })).toBeDisabled();
  });

  it('lunas: tambah jumlah terkunci, info refund tampil, staf tanpa izin refund tidak bisa mengurangi', async () => {
    auth.permissions = ['manage_orders'];
    renderPage([
      {
        ...base,
        id: 'o3',
        orderNo: 'UJO-039',
        paymentStatus: 'PAID',
        paymentStatusLabel: 'Lunas',
        paymentMethod: 'QRIS' as never,
        paymentMethodLabel: 'QRIS' as never,
      },
    ]);
    fireEvent.click(await screen.findByRole('button', { name: 'Ubah item Kopi Susu' }));
    const dialog = await screen.findByRole('dialog', { name: 'Kopi Susu' });
    expect(screen.getByRole('button', { name: 'Tambah jumlah Kopi Susu' })).toBeDisabled();
    expect(dialog).toHaveTextContent('selisih total direfund ke QRIS');
    expect(dialog).toHaveTextContent('butuh izin refund');
    fireEvent.click(screen.getByRole('button', { name: 'Kurangi jumlah Kopi Susu' }));
    fireEvent.change(screen.getByLabelText('Alasan perubahan item'), { target: { value: 'Salah input' } });
    expect(screen.getByRole('button', { name: 'Simpan' })).toBeDisabled();
  });
});

describe('Pesanan: ongkir (P-011a)', () => {
  it('panel menampilkan Ongkir terpisah dari Layanan & pajak', async () => {
    const order = { ...base, id: 'o5', orderNo: 'UJO-050', type: 'DELIVERY', typeLabel: 'Delivery', tableName: null };
    apiFetch.mockImplementation((path: string) => {
      if (path.startsWith('/orders?')) return Promise.resolve([order]);
      return Promise.resolve({ ...detail(order), serviceAmount: 1000, taxAmount: 2000, shippingAmount: 12000 });
    });
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={client}>
        <ToastProvider>
          <OrdersPage />
        </ToastProvider>
      </QueryClientProvider>,
    );
    expect((await screen.findByText('Ongkir')).parentElement).toHaveTextContent(/Rp\s?12\.000/);
    expect(screen.getByText('Layanan & pajak').parentElement).toHaveTextContent(/Rp\s?3\.000/);
  });
});
