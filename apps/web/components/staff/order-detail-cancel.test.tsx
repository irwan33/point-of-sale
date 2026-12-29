import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { ToastProvider } from '@pos/ui';

const apiFetch = vi.hoisted(() => vi.fn());

vi.mock('@/lib/api', async () => {
  const original = (await vi.importActual('@/lib/api')) as Record<string, unknown>;
  return { ...original, apiFetch: (...args: unknown[]) => apiFetch(...args) };
});

import { OrderDetailModal } from './order-detail-modal';

function order(overrides: Record<string, unknown> = {}) {
  return {
    orderNo: 'A-001',
    status: 'CONFIRMED',
    statusLabel: 'Dikonfirmasi',
    paymentStatus: 'PAID',
    paymentStatusLabel: 'Lunas',
    canCancel: true,
    canAdvance: false,
    nextStatus: null,
    nextStatusLabel: null,
    customerName: null,
    customerPhone: null,
    reservationExpiresAt: null,
    items: [{ id: 'i1', name: 'Kopi', quantity: 2, note: '', lineTotal: 40000, modifiers: [] }],
    subtotal: 40000,
    discountAmount: 0,
    serviceAmount: 0,
    taxAmount: 0,
    roundingAmount: 0,
    total: 40000,
    statusHistory: [],
    ...overrides,
  };
}

function renderModal(data: Record<string, unknown>) {
  apiFetch.mockImplementation(async (path: string) => (path === '/orders/A-001' ? data : {}));
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={client}>
      <ToastProvider>
        <OrderDetailModal orderNo="A-001" open onClose={() => undefined} />
      </ToastProvider>
    </QueryClientProvider>,
  );
}

describe('OrderDetailModal: batal pesanan', () => {
  afterEach(() => {
    cleanup();
    apiFetch.mockReset();
  });

  it('pesanan lunas: tombol menyebut refund otomatis beserta nominalnya', async () => {
    renderModal(order());
    await userEvent.click(await screen.findByRole('button', { name: 'Batalkan' }));
    expect(screen.getByRole('button', { name: /Batalkan & refund Rp\s?40\.000/ })).toBeTruthy();
    expect(screen.getByText(/kembalikan uang ke pelanggan/)).toBeTruthy();
  });

  it('pesanan belum bayar: tombol biasa tanpa peringatan refund', async () => {
    renderModal(order({ paymentStatus: 'UNPAID', paymentStatusLabel: 'Belum bayar' }));
    await userEvent.click(await screen.findByRole('button', { name: 'Batalkan' }));
    expect(screen.getByRole('button', { name: 'Batalkan pesanan' })).toBeTruthy();
    expect(screen.queryByText(/kembalikan uang ke pelanggan/)).toBeNull();
  });
});

describe('OrderDetailModal: pilihan per grup', () => {
  afterEach(() => {
    cleanup();
    apiFetch.mockReset();
  });

  it('pilihan bergrup dikelompokkan, Rp0 ikut; baris lama tanpa grup seperti dulu', async () => {
    renderModal(
      order({
        items: [
          {
            id: 'i1',
            name: 'Steak',
            quantity: 1,
            note: 'matang',
            lineTotal: 87000,
            modifiers: [
              { id: 'a', modifierId: 'sp', name: 'SP', price: 0, groupName: 'Sambal' },
              { id: 'b', modifierId: 'bp', name: 'Black pepper', price: 0, groupName: 'Saus steak' },
              { id: 'c', modifierId: 'p', name: 'P', price: 0, groupName: 'Sambal' },
              { id: 'd', modifierId: null, name: 'Keju', price: 7000 },
            ],
          },
        ],
      }),
    );
    expect(await screen.findByText('Sambal: SP, P · Saus steak: Black pepper · Keju · matang')).toBeInTheDocument();
  });
});

describe('OrderDetailModal: ongkir (P-011a)', () => {
  afterEach(() => {
    cleanup();
    apiFetch.mockReset();
  });

  it('Ongkir baris sendiri, tidak dijumlah ke Layanan & pajak; 0 disembunyikan', async () => {
    renderModal(order({ serviceAmount: 2000, taxAmount: 4000, shippingAmount: 12000, total: 58000 }));
    const row = (await screen.findByText('Ongkir')).parentElement!;
    expect(row).toHaveTextContent(/Rp\s?12\.000/);
    expect(screen.getByText('Layanan & pajak').parentElement).toHaveTextContent(/Rp\s?6\.000/);
    cleanup();
    renderModal(order({ shippingAmount: 0 }));
    expect(await screen.findByText('Layanan & pajak')).toBeInTheDocument();
    expect(screen.queryByText('Ongkir')).not.toBeInTheDocument();
  });
});
