import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, render, screen } from '@testing-library/react';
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
});
