import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { ToastProvider } from '@pos/ui';

const apiFetch = vi.hoisted(() => vi.fn());
vi.mock('@/lib/api', async () => {
  const original = (await vi.importActual('@/lib/api')) as Record<string, unknown>;
  return { ...original, apiFetch: (...args: unknown[]) => apiFetch(...args) };
});

import { CustomerApp } from './customer-app';

const store = {
  name: 'Kopi Uji', slug: 'uji', tagline: '', address: '', city: '', phone: '', timezone: 'WIB', logoUrl: null,
  operatingStatus: { isOpen: true, todayCloseTime: '22:00', nextOpeningText: '' },
  channels: { qr: true, web: true }, hoursEnabled: false, qrPaymentMode: 'CASHIER', showEta: false, etaStepMinutes: 5,
  pricing: { taxName: 'Pajak', taxRate: 0, serviceRate: 0, rounding: 0 },
};

afterEach(() => {
  cleanup();
  apiFetch.mockReset();
});

describe('CustomerApp', () => {
  it('menu QR tidak punya tautan ke halaman login staf', async () => {
    apiFetch.mockImplementation((path: string) => {
      if (path.startsWith('/public/menu')) {
        return Promise.resolve({ store, channel: 'QR', table: { id: 't1', name: 'Meja 01' }, session: null, categories: [], products: [] });
      }
      if (path === '/public/store') return Promise.resolve({ store, tables: [] });
      return Promise.resolve([]);
    });
    render(
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <ToastProvider>
          <CustomerApp mode="QR" token="tok-1" />
        </ToastProvider>
      </QueryClientProvider>,
    );
    expect(await screen.findByRole('button', { name: /Pesanan saya/ })).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: /Keluar|Tutup/ })).not.toBeInTheDocument();
    expect(document.querySelector('a[href="/"], a[href="/login"]')).toBeNull();
  });

  it('QR meja: grup wajib menahan tombol tambah sampai dipilih; radio mengganti pilihan', async () => {
    const steak = {
      id: 'p1', name: 'Steak', description: '', imageUrl: '', price: 80000, category: { id: 'c1', name: 'Steak' },
      stockStatus: 'AVAILABLE', available: true, capacity: null, modifiersIncomplete: false,
      modifierGroups: [{ id: 'gk', name: 'Saus steak', minSelect: 1, maxSelect: 1, sortOrder: 0 }],
      modifiers: [
        { id: 'bp', name: 'Black pepper', price: 0, groupId: 'gk', sortOrder: 0 },
        { id: 'mr', name: 'Mushroom', price: 0, groupId: 'gk', sortOrder: 1 },
        { id: 'up', name: 'Upgrade saus', price: 7000, groupId: null, sortOrder: 0 },
      ],
    };
    apiFetch.mockImplementation((path: string) => {
      if (path.startsWith('/public/menu')) {
        return Promise.resolve({ store, channel: 'QR', table: { id: 't1', name: 'Meja 01' }, session: null, categories: [], products: [steak] });
      }
      return Promise.resolve([]);
    });
    render(
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <ToastProvider>
          <CustomerApp mode="QR" token="tok-1" />
        </ToastProvider>
      </QueryClientProvider>,
    );
    fireEvent.click(await screen.findByRole('button', { name: 'Tambah' }));
    const dialog = screen.getByRole('dialog');
    const add = within(dialog).getByRole('button', { name: 'Tambah ke keranjang' });
    expect(add).toBeDisabled();
    expect(within(dialog).getByText(/Saus steak: pilih tepat 1/)).toBeInTheDocument();
    expect(dialog.querySelector('legend')).toHaveTextContent('Saus steak · Wajib pilih 1');
    fireEvent.click(within(dialog).getByRole('radio', { name: 'Black pepper' }));
    fireEvent.click(within(dialog).getByRole('radio', { name: 'Mushroom' }));
    expect(within(dialog).getByRole('radio', { name: 'Black pepper' })).not.toBeChecked();
    fireEvent.click(within(dialog).getByLabelText(/^Upgrade saus/));
    expect(within(dialog).getByLabelText('Harga item')).toHaveTextContent('Rp87.000');
    expect(add).toBeEnabled();
  });
});
