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
vi.mock('next/navigation', async () => ({
  ...((await vi.importActual('next/navigation')) as Record<string, unknown>),
  useRouter: () => ({ push: vi.fn(), replace: vi.fn() }),
}));
vi.mock('@/components/providers/auth-provider', () => ({
  useAuth: () => ({ staff: { id: 'staff-1', name: 'Pemilik', role: 'OWNER', permissions: ['view_reports'] } }),
}));

import PosPage from './page';

const store = {
  id: 'store-1',
  name: 'Toko',
  settings: { paymentMethods: { CASH: true, QRIS: true, CARD: true, UNPAID: true, COMPLIMENT: true } },
  operatingStatus: { isOpen: true, todayCloseTime: '22:00' },
};
const item = (n: number) => ({
  id: `p${n}`, name: `Menu ${n}`, description: '', imageUrl: '', price: 10000, isActive: true,
  publishedChannels: { POS: true }, stockStatus: 'OK', capacity: 10, category: { name: 'Umum' }, modifiers: [],
});

afterEach(() => {
  cleanup();
  apiFetch.mockReset();
});

describe('POS dengan lebih dari 100 menu', () => {
  it('menu ke-101 sampai ke-130 ikut tampil (halaman kedua dibaca)', async () => {
    apiFetch.mockImplementation((path: string) => {
      if (path === '/store') return Promise.resolve(store);
      if (path.startsWith('/products')) {
        const second = path.includes('page=2');
        return Promise.resolve(Array.from({ length: second ? 30 : 100 }, (_, i) => item((second ? 101 : 1) + i)));
      }
      if (path === '/entitlements') return Promise.resolve({ features: { qr: false } });
      return Promise.resolve([]);
    });
    render(
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <ToastProvider>
          <PosPage />
        </ToastProvider>
      </QueryClientProvider>,
    );
    expect(await screen.findByRole('button', { name: 'Tambah Menu 130' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Tambah Menu 1' })).toBeInTheDocument();
    expect(apiFetch).toHaveBeenCalledWith('/products?limit=100&includeInactive=false&page=2');
  });
});
