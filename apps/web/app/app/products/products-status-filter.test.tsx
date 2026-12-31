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

describe('Produk & HPP: filter Aktif / Nonaktif', () => {
  const list = () => [product(), product({ id: 'p2', name: 'Lama', isActive: false })];

  it('bawaan hanya menampilkan produk aktif; filter Nonaktif menampilkan yang nonaktif', async () => {
    mockApi(list());
    const user = userEvent.setup();
    renderPage();

    expect(await screen.findByText('Kopi')).toBeInTheDocument();
    expect(screen.queryByText('Lama')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: /^Aktif \(/ })).toHaveTextContent('(1)');
    expect(screen.getByRole('button', { name: /^Nonaktif \(/ })).toHaveTextContent('(1)');

    await user.click(screen.getByRole('button', { name: /^Nonaktif \(/ }));
    expect(screen.getByText('Lama')).toBeInTheDocument();
    expect(screen.queryByText('Kopi')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Nonaktifkan Lama' })).not.toBeInTheDocument();
  });

  it('Aktifkan mengirim PATCH isActive true', async () => {
    mockApi(list());
    const user = userEvent.setup();
    renderPage();

    await user.click(await screen.findByRole('button', { name: /^Nonaktif \(/ }));
    await user.click(screen.getByRole('button', { name: 'Aktifkan Lama' }));
    await waitFor(() =>
      expect(apiFetch).toHaveBeenCalledWith('/products/p2', { method: 'PATCH', body: { isActive: true } }),
    );
  });

  it('tanpa produk nonaktif, filter Nonaktif menampilkan keterangan kosong', async () => {
    mockApi([product()]);
    const user = userEvent.setup();
    renderPage();

    await user.click(await screen.findByRole('button', { name: /^Nonaktif \(/ }));
    expect(screen.getByText('Tidak ada produk nonaktif')).toBeInTheDocument();
  });
});

describe('Produk & HPP: hapus permanen', () => {
  it('meminta konfirmasi dengan peringatan, lalu DELETE /permanent; Batal tidak memanggil API', async () => {
    mockApi([product()]);
    const user = userEvent.setup();
    renderPage();

    await user.click(await screen.findByRole('button', { name: 'Hapus permanen Kopi' }));
    expect(screen.getByText(/Apakah Anda yakin akan menghapus menu Kopi secara permanen/)).toBeInTheDocument();
    expect(screen.getByText(/tidak dapat dibatalkan/i)).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Batal' }));
    expect(apiFetch.mock.calls.some(([path]) => String(path).endsWith('/permanent'))).toBe(false);

    await user.click(screen.getByRole('button', { name: 'Hapus permanen Kopi' }));
    await user.click(screen.getByRole('button', { name: 'Ya, hapus permanen' }));
    await waitFor(() => expect(apiFetch).toHaveBeenCalledWith('/products/p1/permanent', { method: 'DELETE' }));
  });

  it('juga tersedia di filter Nonaktif', async () => {
    mockApi([product({ id: 'p2', name: 'Lama', isActive: false })]);
    const user = userEvent.setup();
    renderPage();

    await user.click(await screen.findByRole('button', { name: /^Nonaktif \(/ }));
    await user.click(screen.getByRole('button', { name: 'Hapus permanen Lama' }));
    await user.click(screen.getByRole('button', { name: 'Ya, hapus permanen' }));
    await waitFor(() => expect(apiFetch).toHaveBeenCalledWith('/products/p2/permanent', { method: 'DELETE' }));
  });
});
