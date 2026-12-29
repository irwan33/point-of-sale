import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, render, screen } from '@testing-library/react';
import React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { ToastProvider } from '@pos/ui';

const apiFetch = vi.hoisted(() => vi.fn());
const apiFetchResult = vi.hoisted(() => vi.fn());
const auth = vi.hoisted(() => ({ permissions: [] as string[] }));

vi.mock('@/lib/api', async () => {
  const original = (await vi.importActual('@/lib/api')) as Record<string, unknown>;
  return {
    ...original,
    apiFetch: (...args: unknown[]) => apiFetch(...args),
    apiFetchResult: (...args: unknown[]) => apiFetchResult(...args),
  };
});

vi.mock('@/components/providers/auth-provider', () => ({
  useAuth: () => ({
    staff: { id: 'staff-1', tenantId: 't1', role: 'OWNER', permissions: auth.permissions },
  }),
}));

import ProductsPage from './page';

const entitlements = (mod: boolean) => ({
  features: { hpp: mod, inv: mod, mod, qr: false, kds: false, web: false, crm: false, exp: false },
  plan: { id: 'p1', code: mod ? 'EXPERT' : 'BASIC', name: 'Paket', price: 0, maxOutlets: 1, maxStaff: 2, maxProducts: 50, features: [] },
  limits: { outlets: 1, staff: 2, products: 50 },
  usage: { outlets: 1, staff: 1, products: 0 },
  status: 'ACTIVE',
});

const steak = {
  id: 'p1',
  name: 'Steak Ayam Original',
  description: '',
  price: 30000,
  imageUrl: '',
  isActive: true,
  isTracked: false,
  stockStatus: 'AVAILABLE',
  category: { id: 'c1', name: 'Steak' },
  publishedChannels: { POS: true, QR: true, WEB: true },
  recipe: [],
  modifiers: [],
  hpp: null,
  marginPercent: null,
  capacity: null,
  costPrice: null,
  stockQty: null,
};

function renderPage(mod: boolean, permissions: string[]) {
  auth.permissions = permissions;
  apiFetch.mockImplementation((path: string) =>
    Promise.resolve(path === '/entitlements' ? entitlements(mod) : path.startsWith('/products') ? [steak] : []),
  );
  apiFetchResult.mockResolvedValue({ data: [], meta: { page: 1, limit: 100, total: 0, totalPages: 0 } });
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={client}>
      <ToastProvider>
        <ProductsPage />
      </ToastProvider>
    </QueryClientProvider>,
  );
}

afterEach(() => {
  cleanup();
  apiFetch.mockReset();
  apiFetchResult.mockReset();
});

describe('nama menu membuka Detail menu; tombol Pilihan menu sudah tidak ada', () => {
  it('Expert dengan manage_products: nama menu tautan ke /app/products/:id, tanpa tombol Pilihan menu', async () => {
    renderPage(true, ['manage_products']);
    const link = await screen.findByRole('link', { name: /Steak Ayam Original/ });
    expect(link).toHaveAttribute('href', '/app/products/p1');
    // Area klik seluruh sel Produk: kategori ada di dalam tautan, harga tidak.
    expect(link).toHaveTextContent(/Steak Ayam Original\s*Steak/);
    expect(link).not.toHaveTextContent('Rp');
    expect(screen.queryByRole('button', { name: 'Pilihan menu' })).not.toBeInTheDocument();
  });

  it('Basic: nama menu bukan tautan dan tanpa tombol Pilihan menu', async () => {
    renderPage(false, ['manage_products']);
    expect(await screen.findByText('Steak Ayam Original')).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: /Steak Ayam Original/ })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Pilihan menu' })).not.toBeInTheDocument();
  });

  it('peran tanpa manage_products: nama menu bukan tautan, tanpa tombol, tanpa memuat data pilihan', async () => {
    renderPage(true, ['create_order']);
    expect(await screen.findByText('Steak Ayam Original')).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: /Steak Ayam Original/ })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Pilihan menu' })).not.toBeInTheDocument();
    expect(apiFetchResult).not.toHaveBeenCalled();
  });

  it('?edit=<id> dari Detail menu membuka dialog ubah produk yang sudah ada', async () => {
    window.history.replaceState(null, '', '/app/products?edit=p1');
    renderPage(true, ['manage_products']);
    expect(await screen.findByDisplayValue('Steak Ayam Original')).toBeInTheDocument();
    expect(window.location.search).toBe('');
  });
});
