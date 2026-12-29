import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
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

function renderPage(mod: boolean, permissions: string[]) {
  auth.permissions = permissions;
  apiFetch.mockImplementation((path: string) =>
    Promise.resolve(path === '/entitlements' ? entitlements(mod) : []),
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

describe('tombol Pilihan menu', () => {
  it('tampil untuk Expert dengan manage_products dan membuka pengelola', async () => {
    renderPage(true, ['manage_products']);
    await userEvent.setup().click(await screen.findByRole('button', { name: 'Pilihan menu' }));
    expect(await screen.findByText('Belum ada tambahan')).toBeInTheDocument();
  });

  it('tersembunyi untuk Basic', async () => {
    renderPage(false, ['manage_products']);
    await screen.findByRole('button', { name: '+ Kategori' });
    await screen.findByText('Belum ada produk');
    expect(screen.queryByRole('button', { name: 'Pilihan menu' })).not.toBeInTheDocument();
  });

  it('tersembunyi untuk peran tanpa manage_products', async () => {
    renderPage(true, ['create_order']);
    await screen.findByText('Belum ada produk');
    expect(screen.queryByRole('button', { name: 'Pilihan menu' })).not.toBeInTheDocument();
    expect(apiFetchResult).not.toHaveBeenCalled();
  });
});
