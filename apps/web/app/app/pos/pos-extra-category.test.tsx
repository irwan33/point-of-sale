import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { ToastProvider } from '@pos/ui';

const apiFetch = vi.hoisted(() => vi.fn());

vi.mock('@/lib/api', async () => {
  const original = (await vi.importActual('@/lib/api')) as Record<string, unknown>;
  return {
    ...original,
    apiFetch: (...args: unknown[]) => apiFetch(...args),
  };
});

vi.mock('next/navigation', async () => ({
  ...((await vi.importActual('next/navigation')) as Record<string, unknown>),
  useRouter: () => ({ push: vi.fn(), replace: vi.fn() }),
}));
vi.mock('@/components/providers/auth-provider', () => ({
  useAuth: () => ({
    staff: { id: 'staff-1', name: 'Pemilik', role: 'OWNER', permissions: ['view_reports'] },
  }),
}));

import PosPage from './page';


const store = {
  id: 'store-1',
  name: 'Starter Store',
  settings: { paymentMethods: { CASH: true } },
  operatingStatus: { isOpen: true, todayCloseTime: '22:00' },
};

const item = (id: string, name: string, category: string, extras: string[] = []) => ({
  id, name, description: '', imageUrl: '', price: 10000, isActive: true, publishedChannels: { POS: true },
  stockStatus: 'OK', capacity: 9, category: { id: category, name: category }, modifiers: [],
  extraCategories: extras.map((extra) => ({ id: extra, name: extra })),
});

const products = [item('p1', 'Latte', 'Kopi', ['Favorite']), item('p2', 'Sirloin', 'Steak')];

afterEach(() => {
  cleanup();
  apiFetch.mockReset();
});

describe('pos page: kategori tambahan', () => {
  it('chip Favorite menampilkan menu Kopi yang dimasukkan ke Favorite; Kopi tetap memuatnya', async () => {
    apiFetch.mockImplementation((path: string) => {
      if (path === '/store') return Promise.resolve(store);
      if (path.startsWith('/products')) return Promise.resolve(products);
      if (path === '/entitlements') return Promise.resolve({ features: { qr: false } });
      return Promise.resolve([]);
    });
    const client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
    render(
      <QueryClientProvider client={client}>
        <ToastProvider>
          <PosPage />
        </ToastProvider>
      </QueryClientProvider>,
    );
    fireEvent.click(await screen.findByRole('button', { name: /^Favorite/ }));
    expect(screen.getByText('Latte')).toBeInTheDocument();
    expect(screen.queryByText('Sirloin')).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /^Kopi/ }));
    expect(screen.getByText('Latte')).toBeInTheDocument();
    expect(screen.queryByText('Sirloin')).not.toBeInTheDocument();
  });
});
