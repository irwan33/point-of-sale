import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, render, screen, waitFor, within } from '@testing-library/react';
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

function mockApi(products: unknown[]) {
  apiFetch.mockImplementation((path: string, options?: { method?: string }) => {
    const method = options?.method ?? 'GET';
    if (path === '/entitlements') return Promise.resolve(basicEntitlements);
    if (path.startsWith('/products') && method === 'GET') return Promise.resolve(products);
    if (path.startsWith('/categories')) return Promise.resolve([{ id: 'c1', name: 'Coffee', sortOrder: 0, productCount: 1 }]);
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

describe('Produk & HPP (Basic): QTY, edit, hapus', () => {
  it('Produk baru wajib QTY dan mengirim stockQty; QTY tampil di daftar', async () => {
    mockApi([product()]);
    const user = userEvent.setup();
    renderPage();

    expect(await screen.findByRole('columnheader', { name: 'QTY' })).toBeInTheDocument();
    const row = screen.getByText('Kopi').closest('tr') as HTMLElement;
    expect(within(row).getByText('7')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: '+ Produk' }));
    await user.type(screen.getByLabelText('Nama produk'), 'Teh');
    await user.type(screen.getByLabelText('Harga'), '10000');
    const create = screen.getByRole('button', { name: 'Buat produk' });
    expect(create).toBeDisabled();

    await user.type(screen.getByLabelText('QTY dijual'), '12');
    await user.click(create);
    await waitFor(() =>
      expect(apiFetch).toHaveBeenCalledWith(
        '/products',
        expect.objectContaining({ method: 'POST', body: expect.objectContaining({ name: 'Teh', stockQty: 12 }) }),
      ),
    );
  });

  it('tombol HPP diganti Edit: popup terisi data produk dan menyimpan lewat PATCH', async () => {
    mockApi([product()]);
    const user = userEvent.setup();
    renderPage();

    expect(screen.queryByRole('button', { name: 'HPP' })).not.toBeInTheDocument();
    await user.click(await screen.findByRole('button', { name: 'Edit Kopi' }));
    const qty = screen.getByLabelText('QTY dijual');
    expect(qty).toHaveValue(7);
    await user.clear(qty);
    await user.type(qty, '20');
    await user.click(screen.getByRole('button', { name: 'Simpan' }));

    await waitFor(() =>
      expect(apiFetch).toHaveBeenCalledWith(
        '/products/p1',
        expect.objectContaining({
          method: 'PATCH',
          body: expect.objectContaining({ name: 'Kopi', price: 18000, costPrice: 6000, stockQty: 20 }),
        }),
      ),
    );
  });

  it('paket Inventory: Edit tampil di samping Resep, tanpa HPP manual/QTY, dan PATCH tidak mengirimnya', async () => {
    mockApi([product({ isTracked: true, costPrice: null, stockQty: null, recipe: [{ ingredientId: 'i1', ingredientName: 'Ayam', baseUnit: 'pcs', quantity: 1, costPerUnit: 2000, available: 100 }] })]);
    const inventory = { ...basicEntitlements, features: { ...basicEntitlements.features, hpp: true, inv: true } };
    const base = apiFetch.getMockImplementation()!;
    apiFetch.mockImplementation((path: string, options?: { method?: string }) =>
      path === '/entitlements' ? Promise.resolve(inventory) : base(path, options),
    );
    const user = userEvent.setup();
    renderPage();

    expect(await screen.findByRole('button', { name: 'Resep' })).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Edit Kopi' }));
    expect(screen.queryByLabelText('QTY dijual')).not.toBeInTheDocument();
    const name = screen.getByDisplayValue('Kopi');
    await user.clear(name);
    await user.type(name, 'Kopi Susu');
    await user.click(screen.getByRole('button', { name: 'Simpan' }));

    await waitFor(() => {
      const call = apiFetch.mock.calls.find(([path, options]) => path === '/products/p1' && options?.method === 'PATCH');
      expect(call?.[1].body).toEqual({ name: 'Kopi Susu', description: '', categoryId: 'c1', extraCategoryIds: [], price: 18000, imageUrl: '' });
    });
  });

  it('Nonaktifkan meminta konfirmasi lalu DELETE; produk nonaktif tidak tampil', async () => {
    mockApi([product(), product({ id: 'p2', name: 'Lama', isActive: false })]);
    const user = userEvent.setup();
    renderPage();

    await user.click(await screen.findByRole('button', { name: 'Nonaktifkan Kopi' }));
    expect(screen.queryByText('Lama')).not.toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Nonaktifkan produk' }));
    await waitFor(() => expect(apiFetch).toHaveBeenCalledWith('/products/p1', { method: 'DELETE' }));
  });

  it('produk dengan modifiersIncomplete ditandai "Pilihan menu belum lengkap"', async () => {
    mockApi([product(), product({ id: 'p2', name: 'Steak Crispy', modifiersIncomplete: true })]);
    renderPage();
    const badge = await screen.findByText('Pilihan menu belum lengkap');
    expect(badge.closest('tr')).toHaveTextContent('Steak Crispy');
    expect(screen.getAllByText('Pilihan menu belum lengkap')).toHaveLength(1);
  });
});
