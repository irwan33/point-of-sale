import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, render, screen, waitFor } from '@testing-library/react';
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
    code: 'STARTER',
    name: 'Starter',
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

afterEach(() => {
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
      if (path.startsWith('/tables')) return Promise.resolve([{ id: 't1', name: 'Meja 1', isActive: true }]);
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
    await waitFor(() => expect(screen.getAllByText(/Fitur QR meja tersedia di paket/).length).toBeGreaterThan(0));
    expect(screen.queryByText(/Gagal memuat data:/)).not.toBeInTheDocument();
  });
});
