import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { ToastProvider } from '@pos/ui';

const apiFetch = vi.hoisted(() => vi.fn());

vi.mock('@/lib/api', async () => {
  const original = (await vi.importActual('@/lib/api')) as Record<string, unknown>;
  return { ...original, apiFetch: (...args: unknown[]) => apiFetch(...args) };
});

vi.mock('@/components/providers/auth-provider', () => ({
  useAuth: () => ({ staff: { id: 'staff-1', name: 'Pemilik', role: 'OWNER', permissions: [] } }),
}));

import ProductsPage from './page';

const basicEntitlements = {
  features: { hpp: false, inv: false, qr: false, kds: false, web: false, crm: false, exp: false },
  plan: { id: 'p1', code: 'BASIC', name: 'Basic', price: 99000, maxOutlets: 1, maxStaff: 2, maxProducts: 50, features: [] },
  limits: { outlets: 1, staff: 2, products: 50 },
  usage: { outlets: 1, staff: 1, products: 1 },
  status: 'ACTIVE',
};

function product(overrides: Record<string, unknown> = {}) {
  return {
    id: 'p1',
    name: 'Kopi',
    description: '',
    category: { id: 'c1', name: 'Coffee' },
    price: 18000,
    imageUrl: '',
    isTracked: false,
    isActive: true,
    costPrice: 6000,
    stockQty: 7,
    publishedChannels: { POS: true, QR: false, WEB: false },
    recipe: [],
    modifiers: [],
    hpp: 6000,
    marginPercent: 67,
    capacity: 7,
    stockStatus: 'AVAILABLE',
    limitingIngredient: null,
    createdAt: '2026-12-20T00:00:00.000Z',
    updatedAt: '2026-12-20T00:00:00.000Z',
    ...overrides,
  };
}


const categoriesList = [
  { id: 'c1', name: 'Coffee', sortOrder: 0, productCount: 1 },
  { id: 'c2', name: 'Favorite', sortOrder: 1, productCount: 0 },
];

function mockApi(products: unknown[]) {
  apiFetch.mockImplementation((path: string, options?: { method?: string }) => {
    const method = options?.method ?? 'GET';
    if (path === '/entitlements') return Promise.resolve(basicEntitlements);
    if (path.startsWith('/products') && method === 'GET') return Promise.resolve(products);
    if (path.startsWith('/categories')) return Promise.resolve(categoriesList);
    if (path.startsWith('/products')) return Promise.resolve(product());
    return Promise.resolve([]);
  });
}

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

describe('Produk & HPP: kategori tambahan (Favorite)', () => {
  it('Edit: kategori utama tidak bisa dipilih lagi sebagai tambahan; Favorite dipilih lalu PATCH mengirim extraCategoryIds', async () => {
    mockApi([product()]);
    const user = userEvent.setup();
    renderPage();

    await user.click(await screen.findByRole('button', { name: 'Edit Kopi' }));
    expect(screen.getByText('Masuk juga ke kategori')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Coffee' })).not.toBeInTheDocument();
    const favorite = screen.getByRole('button', { name: 'Favorite' });
    expect(favorite).toHaveAttribute('aria-pressed', 'false');
    await user.click(favorite);
    expect(favorite).toHaveAttribute('aria-pressed', 'true');
    await user.click(screen.getByRole('button', { name: 'Simpan' }));

    await waitFor(() =>
      expect(apiFetch).toHaveBeenCalledWith(
        '/products/p1',
        expect.objectContaining({ method: 'PATCH', body: expect.objectContaining({ categoryId: 'c1', extraCategoryIds: ['c2'] }) }),
      ),
    );
  });

  it('Edit menu yang sudah ada di Favorite: pilihan terisi; dikeluarkan mengirim daftar kosong', async () => {
    mockApi([product({ extraCategories: [{ id: 'c2', name: 'Favorite' }] })]);
    const user = userEvent.setup();
    renderPage();

    await user.click(await screen.findByRole('button', { name: 'Edit Kopi' }));
    expect(screen.getByText('Masuk juga ke kategori')).toBeInTheDocument();
    const favorite = screen.getByRole('button', { name: 'Favorite' });
    expect(favorite).toHaveAttribute('aria-pressed', 'true');
    await user.click(favorite);
    await user.click(screen.getByRole('button', { name: 'Simpan' }));

    await waitFor(() =>
      expect(apiFetch).toHaveBeenCalledWith(
        '/products/p1',
        expect.objectContaining({ body: expect.objectContaining({ extraCategoryIds: [] }) }),
      ),
    );
  });

  it('chip Favorite menampilkan menu Coffee yang dimasukkan ke Favorite dan menghitungnya; Coffee tetap memuatnya', async () => {
    mockApi([product({ extraCategories: [{ id: 'c2', name: 'Favorite' }] }), product({ id: 'p2', name: 'Teh', category: { id: 'c1', name: 'Coffee' } })]);
    const user = userEvent.setup();
    renderPage();

    const chip = await screen.findByRole('button', { name: 'Favorite 1' });
    await user.click(chip);
    expect(screen.getByText('Kopi')).toBeInTheDocument();
    expect(screen.queryByText('Teh')).not.toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Coffee 2' }));
    expect(screen.getByText('Kopi')).toBeInTheDocument();
    expect(screen.getByText('Teh')).toBeInTheDocument();
  });
});
