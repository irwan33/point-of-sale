import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { ToastProvider } from '@pos/ui';

import { ApiError } from '@/lib/api';

const apiFetch = vi.hoisted(() => vi.fn());
const tablesCalls = vi.hoisted(() => ({ count: 0 }));

vi.mock('@/lib/api', async () => {
  const original = (await vi.importActual('@/lib/api')) as Record<string, unknown>;
  return {
    ...original,
    apiFetch: (...args: unknown[]) => apiFetch(...args),
  };
});

// Kasir memakai useRouter untuk mode tambah pesanan; di tes tidak ada app router.
vi.mock('next/navigation', async () => ({
  ...((await vi.importActual('next/navigation')) as Record<string, unknown>),
  useRouter: () => ({ push: vi.fn(), replace: vi.fn() }),
}));
vi.mock('@/components/providers/auth-provider', () => ({
  useAuth: () => ({
    staff: {
      id: 'staff-1',
      name: 'Pemilik',
      role: 'OWNER',
      permissions: ['view_reports'],
    },
  }),
}));

import PosPage from './page';

const entitlements = (qr: boolean) => ({
  tenantId: 'tenant-1',
  tenantName: 'Starter Tenant',
  tenantSlug: 'starter',
  status: 'ACTIVE',
  plan: {
    id: 'plan-1',
    code: 'BASIC',
    name: 'Basic',
    price: 99000,
    maxOutlets: 1,
    maxStaff: 2,
    maxProducts: 50,
    features: [],
  },
  features: {
    hpp: false,
    qr,
    kds: false,
    web: false,
    crm: false,
    exp: false,
  },
  limits: { outlets: 1, staff: 2, products: 50 },
  usage: { outlets: 1, staff: 1, products: 0 },
  endsAt: null,
  graceEndsAt: null,
  suspendedAt: null,
  terminatedAt: null,
  deleteAfter: null,
});

const store = {
  id: 'store-1',
  name: 'Starter Store',
  settings: { paymentMethods: { CASH: true, QRIS: true, CARD: true, UNPAID: true } },
  operatingStatus: { isOpen: true, todayCloseTime: '22:00' },
};

function renderPos() {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  return render(
    <QueryClientProvider client={client}>
      <ToastProvider>
        <PosPage />
      </ToastProvider>
    </QueryClientProvider>,
  );
}

// Order detail ada di lembar bawah: buka lewat tombol "Order Detail" lalu pastikan judulnya tampil.
async function openOrder() {
  fireEvent.click(await screen.findByRole('button', { name: /Order Detail/ }));
  expect(await screen.findByRole('dialog', { name: 'Order detail' })).toBeInTheDocument();
}

// Lebar ponsel: matchMedia tiruan agar useIsPhone memilih tampilan ponsel.
function asPhone() {
  vi.stubGlobal('matchMedia', (query: string) => ({
    matches: query.includes('max-width'),
    media: query,
    addEventListener: () => undefined,
    removeEventListener: () => undefined,
  }));
}

afterEach(() => {
  vi.unstubAllGlobals();
  cleanup();
  apiFetch.mockReset();
  tablesCalls.count = 0;
});

describe('POS dan entitlement', () => {
  it('Starter: POS tampil, QR tidak dipanggil, dan catatan upgrade muncul', async () => {
    apiFetch.mockImplementation((path: string) => {
      if (path === '/store') return Promise.resolve(store);
      if (path.startsWith('/products')) return Promise.resolve([]);
      if (path === '/entitlements') return Promise.resolve(entitlements(false));
      if (path.startsWith('/tables')) {
        tablesCalls.count += 1;
        return Promise.reject(new ApiError('fitur_tidak_tersedia', 'Fitur QR tidak tersedia', 403));
      }
      return Promise.resolve([]);
    });

    renderPos();
    expect(await screen.findByText('Order detail')).toBeInTheDocument();
    expect(screen.queryByText(/Gagal memuat data/)).not.toBeInTheDocument();
    expect(screen.getAllByText(/Fitur QR meja tersedia di paket/).length).toBeGreaterThan(0);
    expect(tablesCalls.count).toBe(0);
  });

  it('QR tersedia: bagian meja tampil tanpa mematikan POS', async () => {
    apiFetch.mockImplementation((path: string) => {
      if (path === '/store') return Promise.resolve(store);
      if (path.startsWith('/products')) return Promise.resolve([]);
      if (path === '/entitlements') return Promise.resolve(entitlements(true));
      if (path.startsWith('/tables'))
        return Promise.resolve([{ id: 't1', name: 'Meja 1', isActive: true }]);
      return Promise.resolve([]);
    });

    renderPos();
    expect(await screen.findByText('Order detail')).toBeInTheDocument();
    expect(screen.getByLabelText('Tipe pesanan')).toBeInTheDocument();
    expect(screen.getByRole('option', { name: 'Dine-in' })).toBeInTheDocument();
  });

  it('tables 500 tetap hanya error bagian meja, POS hidup', async () => {
    apiFetch.mockImplementation((path: string) => {
      if (path === '/store') return Promise.resolve(store);
      if (path.startsWith('/products')) return Promise.resolve([]);
      if (path === '/entitlements') return Promise.resolve(entitlements(true));
      if (path.startsWith('/tables')) return Promise.reject(new Error('server error'));
      return Promise.resolve([]);
    });

    renderPos();
    expect(await screen.findByText('Order detail')).toBeInTheDocument();
    await waitFor(() => expect(screen.getByText('Gagal memuat data meja.')).toBeInTheDocument());
    expect(screen.queryByText(/Gagal memuat data:/)).not.toBeInTheDocument();
  });

  it('tables 403 entitlement menampilkan catatan fitur, bukan error global', async () => {
    apiFetch.mockImplementation((path: string) => {
      if (path === '/store') return Promise.resolve(store);
      if (path.startsWith('/products')) return Promise.resolve([]);
      if (path === '/entitlements') return Promise.resolve(entitlements(true));
      if (path.startsWith('/tables')) {
        return Promise.reject(new ApiError('fitur_tidak_tersedia', 'Fitur QR tidak tersedia', 403));
      }
      return Promise.resolve([]);
    });

    renderPos();
    expect(await screen.findByText('Order detail')).toBeInTheDocument();
    await waitFor(() =>
      expect(screen.getAllByText(/Fitur QR meja tersedia di paket/).length).toBeGreaterThan(0),
    );
    expect(screen.queryByText(/Gagal memuat data:/)).not.toBeInTheDocument();
  });

  it('ponsel: Order detail ada di lembar bawah, bukan panel samping', async () => {
    asPhone();
    apiFetch.mockImplementation((path: string) => {
      if (path === '/store') return Promise.resolve(store);
      if (path.startsWith('/products')) return Promise.resolve([]);
      if (path === '/entitlements') return Promise.resolve(entitlements(true));
      if (path.startsWith('/tables')) return Promise.resolve([]);
      return Promise.resolve([]);
    });

    renderPos();
    expect(await screen.findByRole('button', { name: /Order Detail/ })).toBeInTheDocument();
    expect(screen.queryByText('Order detail')).not.toBeInTheDocument();
    await openOrder();
    expect(screen.getByLabelText('Tipe pesanan')).toBeInTheDocument();
  });

  it('ponsel: tambah menu dari daftar, jumlah dan total tampil di tombol dan lembar order', async () => {
    const product = {
      id: 'p1',
      name: 'Cafe Latte',
      description: 'Regular, oat milk',
      imageUrl: '',
      price: 28000,
      isActive: true,
      publishedChannels: { POS: true },
      stockStatus: 'OK',
      capacity: 34,
      category: { name: 'Coffee' },
      modifiers: [],
    };
    asPhone();
    apiFetch.mockImplementation((path: string) => {
      if (path === '/store') return Promise.resolve(store);
      if (path.startsWith('/products')) return Promise.resolve([product]);
      if (path === '/entitlements') return Promise.resolve(entitlements(true));
      if (path.startsWith('/tables')) return Promise.resolve([]);
      return Promise.resolve([]);
    });

    renderPos();
    expect(await screen.findByText('Regular, oat milk · 34 stok')).toBeInTheDocument();
    expect(screen.getByText('Menampilkan 1 menu')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Tambah Cafe Latte' }));
    fireEvent.click(screen.getByRole('button', { name: 'Tambah Cafe Latte' }));
    const bar = screen.getByRole('button', { name: /Order Detail/ });
    expect(bar).toHaveTextContent('2 item');
    expect(bar).toHaveTextContent(/56\.000/);

    await openOrder();
    const dialog = screen.getByRole('dialog', { name: 'Order detail' });
    expect(dialog).toHaveTextContent('Cafe Latte');
    expect(screen.getByLabelText('Jumlah Cafe Latte')).toHaveTextContent('2');
    fireEvent.click(screen.getByRole('button', { name: 'Kurangi jumlah Cafe Latte' }));
    expect(screen.getByLabelText('Jumlah Cafe Latte')).toHaveTextContent('1');
    expect(dialog).toHaveTextContent(/Total pembayaran\s*Rp\s?28\.000/);
  });
});
