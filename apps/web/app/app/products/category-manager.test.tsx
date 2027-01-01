import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { ToastProvider } from '@pos/ui';

const apiFetch = vi.hoisted(() => vi.fn());
const auth = vi.hoisted(() => ({ role: 'OWNER' }));

vi.mock('@/lib/api', async () => {
  const original = (await vi.importActual('@/lib/api')) as Record<string, unknown>;
  return { ...original, apiFetch: (...args: unknown[]) => apiFetch(...args) };
});

vi.mock('@/components/providers/auth-provider', () => ({
  useAuth: () => ({ staff: { id: 'staff-1', name: 'Pemilik', role: auth.role, permissions: auth.role === 'OWNER' ? ['manage_products'] : [] } }),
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

type Cat = { id: string; name: string; sortOrder: number; productCount: number };

let cats: Cat[] = [];
let failures: Record<string, unknown> = {};

function mockApi(products: unknown[]) {
  apiFetch.mockImplementation((path: string, options?: { method?: string; body?: unknown }) => {
    const method = options?.method ?? 'GET';
    const failure = failures[`${method} ${path}`];
    if (failure) return Promise.reject(failure);
    if (path === '/entitlements') return Promise.resolve(basicEntitlements);
    if (path === '/categories/order' && method === 'PUT') {
      const ids = (options?.body as { ids: string[] }).ids;
      cats = ids.map((id, index) => ({ ...cats.find((c) => c.id === id)!, sortOrder: index }));
      return Promise.resolve({ ids });
    }
    if (path.startsWith('/categories/') && method === 'DELETE') {
      cats = cats.filter((c) => c.id !== path.split('/')[2]);
      return Promise.resolve({ id: 'x' });
    }
    if (path.startsWith('/categories/') && method === 'PATCH') {
      const id = path.split('/')[2];
      cats = cats.map((c) => (c.id === id ? { ...c, name: (options?.body as { name: string }).name } : c));
      return Promise.resolve(cats.find((c) => c.id === id));
    }
    if (path.startsWith('/categories')) return Promise.resolve(cats);
    if (path.startsWith('/products') && method === 'GET') return Promise.resolve(products);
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


class FakeApiError extends Error {
  constructor(readonly status: number, message: string, readonly details?: unknown) {
    super(message);
  }
}

afterEach(() => {
  failures = {};
  auth.role = 'OWNER';
});

const p = (id: string, name: string, cat: string, isActive = true) =>
  product({ id, name, isActive, category: { id: cat, name: cat === 'c1' ? 'Kopi' : cat === 'c2' ? 'Steak' : 'Minuman' } });

function seed() {
  cats = [
    { id: 'c1', name: 'Kopi', sortOrder: 0, productCount: 1 },
    { id: 'c2', name: 'Steak', sortOrder: 1, productCount: 3 },
    { id: 'c3', name: 'Minuman', sortOrder: 2, productCount: 0 },
  ];
  return [p('a', 'Latte', 'c1'), p('b', 'Sirloin', 'c2'), p('c', 'Tenderloin', 'c2'), p('d', 'Steak Lama', 'c2', false)];
}

async function openManager(user: ReturnType<typeof userEvent.setup>) {
  await user.click(await screen.findByRole('button', { name: 'Kelola kategori' }));
  return screen.getByRole('dialog', { name: /Kelola kategori/ });
}

describe('P-013 tahap B: Kelola kategori dan filter kategori', () => {
  it('products page: tombol Kelola kategori menurut izin', async () => {
    mockApi(seed());
    renderPage();
    expect(await screen.findByRole('button', { name: 'Kelola kategori' })).toBeInTheDocument();
    cleanup();
    auth.role = 'CASHIER';
    renderPage();
    await screen.findByText('Latte');
    expect(screen.queryByRole('button', { name: 'Kelola kategori' })).not.toBeInTheDocument();
  });

  it('kelola kategori: naik satu tempat satu panggilan', async () => {
    mockApi(seed());
    const user = userEvent.setup();
    renderPage();
    await openManager(user);
    await user.click(await screen.findByRole('button', { name: 'Naikkan Minuman' }));
    await waitFor(() => expect(apiFetch).toHaveBeenCalledWith('/categories/order', { method: 'PUT', body: { ids: ['c1', 'c3', 'c2'] } }));
    expect(apiFetch.mock.calls.filter(([path]) => path === '/categories/order')).toHaveLength(1);
    const names = await waitFor(() => {
      const rows = screen.getAllByRole('listitem').map((li) => li.textContent ?? '');
      expect(rows[1]).toContain('Minuman');
      return rows;
    });
    expect(names).toHaveLength(3);
  });

  it('kelola kategori: klik panah beruntun tersimpan berurutan, fokus tetap di panah, status tanpa toast', async () => {
    mockApi(seed());
    const user = userEvent.setup();
    renderPage();
    await openManager(user);
    await user.click(await screen.findByRole('button', { name: 'Naikkan Minuman' }));
    expect(document.activeElement).toHaveAttribute('aria-label', 'Naikkan Minuman');
    await user.click(screen.getByRole('button', { name: 'Naikkan Minuman' }));
    expect(await screen.findByText('Urutan tersimpan')).toBeInTheDocument();
    const puts = apiFetch.mock.calls.filter(([path]) => path === '/categories/order').map(([, init]) => (init as { body: { ids: string[] } }).body.ids);
    expect(puts).toEqual([['c1', 'c3', 'c2'], ['c3', 'c1', 'c2']]);
    expect(screen.getAllByRole('listitem')[0]?.textContent).toContain('Minuman');
    expect(screen.queryByText('Urutan disimpan.')).not.toBeInTheDocument();
  });

  it('kelola kategori: gagal simpan urutan mengembalikan posisi', async () => {
    mockApi(seed());
    failures['PUT /categories/order'] = new FakeApiError(500, 'gagal');
    const user = userEvent.setup();
    renderPage();
    await openManager(user);
    await user.click(await screen.findByRole('button', { name: 'Naikkan Minuman' }));
    expect(await screen.findByText(/Urutan belum tersimpan/)).toBeInTheDocument();
    expect(screen.getAllByRole('listitem')[2]?.textContent).toContain('Minuman');
    expect(screen.getByRole('button', { name: 'Coba lagi' })).toBeInTheDocument();
  });

  it('kelola kategori: validasi ganti nama', async () => {
    mockApi(seed());
    const user = userEvent.setup();
    renderPage();
    await openManager(user);
    await user.click(await screen.findByRole('button', { name: 'Ganti nama Kopi' }));
    const input = screen.getByLabelText('Nama baru untuk Kopi');
    await user.clear(input);
    await user.click(screen.getByRole('button', { name: 'Simpan' }));
    expect(screen.getByText('Nama kategori wajib diisi.')).toBeInTheDocument();
    await user.type(input, 'x'.repeat(41));
    await user.click(screen.getByRole('button', { name: 'Simpan' }));
    expect(screen.getByText('Paling banyak 40 huruf.')).toBeInTheDocument();
    failures['PATCH /categories/c1'] = new (await import('@/lib/api')).ApiError('CONFLICT', 'kembar', 409);
    await user.clear(input);
    await user.type(input, 'Steak');
    await user.click(screen.getByRole('button', { name: 'Simpan' }));
    expect(await screen.findByText('Sudah ada kategori bernama ini. Pakai nama lain.')).toBeInTheDocument();
    expect(screen.getByLabelText('Nama baru untuk Kopi')).toHaveValue('Steak');
    delete failures['PATCH /categories/c1'];
    await user.clear(input);
    await user.type(input, '  Espresso  ');
    await user.click(screen.getByRole('button', { name: 'Simpan' }));
    await waitFor(() => expect(apiFetch).toHaveBeenCalledWith('/categories/c1', { method: 'PATCH', body: { name: 'Espresso' } }));
  });

  it('kelola kategori: hapus kosong dengan konfirmasi, Batal tidak mengubah apa pun', async () => {
    mockApi(seed());
    const user = userEvent.setup();
    renderPage();
    await openManager(user);
    await user.click(await screen.findByRole('button', { name: 'Hapus Minuman' }));
    await user.click(screen.getByRole('button', { name: 'Batal' }));
    expect(apiFetch.mock.calls.some(([, o]) => o?.method === 'DELETE')).toBe(false);
    await user.click(screen.getByRole('button', { name: 'Hapus Minuman' }));
    await user.click(screen.getByRole('button', { name: 'Ya, hapus' }));
    await waitFor(() => expect(apiFetch).toHaveBeenCalledWith('/categories/c3', { method: 'DELETE' }));
  });

  it('kelola kategori: dialog belum bisa dihapus, tanpa panggilan DELETE, Lihat menunya membuka filter', async () => {
    mockApi(seed());
    const user = userEvent.setup();
    renderPage();
    await openManager(user);
    await user.click(await screen.findByRole('button', { name: 'Hapus Steak' }));
    expect(screen.getByText(/Masih ada 3 menu di kategori ini: 2 aktif dan 1 nonaktif/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Ya, hapus' })).not.toBeInTheDocument();
    expect(apiFetch.mock.calls.some(([, o]) => o?.method === 'DELETE')).toBe(false);
    await user.click(screen.getByRole('button', { name: 'Lihat menunya' }));
    expect(screen.getByRole('button', { name: /^Steak 2/ })).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByText('Sirloin')).toBeInTheDocument();
    expect(screen.queryByText('Latte')).not.toBeInTheDocument();
  });

  it('kelola kategori: 409 dari server tampil dialog jumlah terbaru', async () => {
    const list = seed();
    mockApi(list);
    cats = cats.map((c) => (c.id === 'c3' ? { ...c, productCount: 0 } : c));
    failures['DELETE /categories/c3'] = new (await import('@/lib/api')).ApiError('CONFLICT', 'berisi', 409, { total: 2, active: 2, inactive: 0 });
    const user = userEvent.setup();
    renderPage();
    await openManager(user);
    await user.click(await screen.findByRole('button', { name: 'Hapus Minuman' }));
    await user.click(screen.getByRole('button', { name: 'Ya, hapus' }));
    expect(await screen.findByText(/Masih ada 2 menu di kategori ini, semuanya aktif/)).toBeInTheDocument();
  });

  it('products page: filter kategori', async () => {
    mockApi(seed());
    const user = userEvent.setup();
    renderPage();
    await screen.findByText('Latte');
    expect(screen.queryByRole('button', { name: /^Minuman/ })).not.toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: /^Steak 2/ }));
    expect(screen.queryByText('Latte')).not.toBeInTheDocument();
    expect(screen.getByText('Sirloin')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /^Aktif \(/ })).toHaveTextContent('(3)');
    await user.click(screen.getByRole('button', { name: /^Nonaktif \(/ }));
    expect(screen.getByRole('button', { name: /^Steak 1/ })).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByText('Steak Lama')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /^Kopi/ })).not.toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: /^Aktif \(/ }));
    await user.click(screen.getByRole('button', { name: /^Kopi 1/ }));
    await user.click(screen.getByRole('button', { name: /^Nonaktif \(/ }));
    expect(screen.getByText('Tidak ada menu nonaktif di kategori Kopi')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /^Kopi 0/ })).toHaveAttribute('aria-pressed', 'true');
    await user.click(screen.getByRole('button', { name: 'Lihat semua kategori' }));
    expect(screen.getByText('Steak Lama')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /^Semua/ })).toHaveAttribute('aria-pressed', 'true');
  });

  it('kategori baru: tanpa urutan tampil', async () => {
    mockApi(seed());
    const user = userEvent.setup();
    renderPage();
    await user.click(await screen.findByRole('button', { name: '+ Kategori' }));
    expect(screen.queryByText('Urutan tampil')).not.toBeInTheDocument();
    await user.type(screen.getByPlaceholderText('Contoh: Coffee'), 'Dessert');
    await user.click(screen.getByRole('button', { name: 'Simpan kategori' }));
    await waitFor(() => expect(apiFetch).toHaveBeenCalledWith('/categories', { method: 'POST', body: { name: 'Dessert' } }));
  });
});
