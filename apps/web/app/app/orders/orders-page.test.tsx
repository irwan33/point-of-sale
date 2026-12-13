import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { ToastProvider } from '@pos/ui';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';

const apiFetch = vi.hoisted(() => vi.fn());
const push = vi.hoisted(() => vi.fn());

vi.mock('@/lib/api', async () => {
  const original = (await vi.importActual('@/lib/api')) as Record<string, unknown>;
  return { ...original, apiFetch: (...args: unknown[]) => apiFetch(...args) };
});
vi.mock('next/navigation', async () => ({
  ...((await vi.importActual('next/navigation')) as Record<string, unknown>),
  useRouter: () => ({ push, replace: vi.fn() }),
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
  apiFetch.mockImplementation((path: string) => {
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
