import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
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

vi.mock('@/components/providers/auth-provider', () => ({
  useAuth: () => ({
    staff: { id: 'staff-1', name: 'Pemilik', role: 'OWNER', permissions: [] },
  }),
}));

import ProductsPage from './page';

const starterEntitlements = {
  features: { hpp: false, qr: false, kds: false, web: false, crm: false, exp: false },
  plan: { id: 'p1', code: 'STARTER', name: 'Starter', price: 99000, maxOutlets: 1, maxStaff: 2, maxProducts: 50, features: [] },
  limits: { outlets: 1, staff: 2, products: 50 },
  usage: { outlets: 1, staff: 1, products: 0 },
  status: 'ACTIVE',
};

function renderPage() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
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
});

describe('form kategori produk', () => {
  it('tombol + Kategori tampil untuk OWNER Starter dan kategori tersimpan tampil di form produk', async () => {
    const categories = [{ id: 'c1', name: 'Coffee', sortOrder: 0, productCount: 0 }];
    apiFetch.mockImplementation((path: string, options?: { method?: string; body?: { name?: string } }) => {
      if (path === '/entitlements') return Promise.resolve(starterEntitlements);
      if (path.startsWith('/products')) return Promise.resolve([]);
      if (path.startsWith('/ingredients')) return Promise.resolve([]);
      if (path.startsWith('/categories') && (options?.method ?? 'GET') === 'GET') {
        return Promise.resolve([...categories]);
      }
      if (path === '/categories' && options?.method === 'POST') {
        const created = {
          id: 'c2',
          name: options.body?.name ?? '',
          sortOrder: 0,
          productCount: 0,
        };
        categories.push(created);
        return Promise.resolve(created);
      }
      return Promise.resolve([]);
    });

    const user = userEvent.setup();
    renderPage();

    const addCategory = await screen.findByRole('button', { name: '+ Kategori' });
    expect(addCategory).toBeInTheDocument();
    await user.click(addCategory);

    await user.type(screen.getByLabelText('Nama kategori'), 'Dessert Baru');
    await user.click(screen.getByRole('button', { name: 'Simpan kategori' }));

    await waitFor(() =>
      expect(apiFetch).toHaveBeenCalledWith(
        '/categories',
        expect.objectContaining({
          method: 'POST',
          body: expect.objectContaining({ name: 'Dessert Baru' }),
        }),
      ),
    );

    await user.click(screen.getByRole('button', { name: '+ Produk' }));
    await waitFor(() =>
      expect(screen.getByRole('option', { name: 'Dessert Baru' })).toBeInTheDocument(),
    );
  });
});
