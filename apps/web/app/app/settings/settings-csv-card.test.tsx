import { FEATURE_CODES } from '@pos/shared';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { ToastProvider } from '@pos/ui';

const apiFetch = vi.hoisted(() => vi.fn());
const state = vi.hoisted(() => ({ features: [] as readonly string[], permissions: [] as string[] }));

vi.mock('@/lib/api', async () => {
  const original = (await vi.importActual('@/lib/api')) as Record<string, unknown>;
  return { ...original, apiFetch: (...args: unknown[]) => apiFetch(...args) };
});
vi.mock('next/navigation', async () => ({
  ...((await vi.importActual('next/navigation')) as Record<string, unknown>),
  useRouter: () => ({ push: vi.fn(), replace: vi.fn() }),
}));
vi.mock('@/lib/entitlements', async () => ({
  ...((await vi.importActual('@/lib/entitlements')) as Record<string, unknown>),
  useEntitlements: () => ({ data: { features: Object.fromEntries(state.features.map((code) => [code, true])) } }),
}));
vi.mock('@/components/providers/auth-provider', () => ({
  useAuth: () => ({ staff: { id: 'staff-1', name: 'Uji', role: 'OWNER', permissions: state.permissions } }),
}));

import SettingsPage from './page';

const paymentMethods = { CASH: true, QRIS: true, CARD: true, UNPAID: true, COMPLIMENT: false };
const store = {
  id: 'store-1',
  name: 'Toko Uji',
  tagline: '',
  address: '',
  city: '',
  phone: '',
  email: '',
  slug: 'tokouji',
  timezone: 'WIB',
  logoUrl: '',
  settings: {
    taxName: 'Pajak',
    taxRate: 0,
    serviceRate: 0,
    rounding: 0,
    reservationMinutes: 2,
    qrPaymentMode: 'BOTH',
    autoConfirmQr: false,
    maxPendingPerTable: 3,
    etaStepMinutes: 2,
    showEta: true,
    soundOnNewOrder: false,
    webEnabled: true,
    qrEnabled: true,
    hoursEnabled: false,
    paymentMethods,
  },
  receipt: { header: '', footer: '', showLogo: false, showQr: false, paperWidth: 58 },
  hours: [],
  holidays: [],
  operatingStatus: { isOpen: true, todayCloseTime: '22:00' },
};

afterEach(() => {
  cleanup();
  apiFetch.mockReset();
});

async function openDataTab(features: readonly string[], permissions: string[]) {
  state.features = features;
  state.permissions = permissions;
  apiFetch.mockImplementation((path: string) => Promise.resolve(path === '/store' ? store : []));
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={client}>
      <ToastProvider>
        <SettingsPage />
      </ToastProvider>
    </QueryClientProvider>,
  );
  fireEvent.click(await screen.findByText('Data dan sistem'));
}

describe('Pengaturan: kartu CSV menu (P-008c kriteria 7)', () => {
  it('Basic berizin: kartu Basic', async () => {
    await openDataTab(['kds'], ['manage_products']);
    expect(await screen.findByText('Impor dan ekspor menu (CSV)')).toBeInTheDocument();
    expect(screen.queryByText('Impor / ekspor menu dan resep (CSV)')).not.toBeInTheDocument();
  });

  it('Expert berizin: kartu Expert tetap', async () => {
    await openDataTab(FEATURE_CODES, ['manage_products']);
    expect(await screen.findByText('Impor / ekspor menu dan resep (CSV)')).toBeInTheDocument();
    expect(screen.queryByText('Impor dan ekspor menu (CSV)')).not.toBeInTheDocument();
  });

  it('tanpa manage_products (kasir, dapur): tidak ada kartu CSV', async () => {
    await openDataTab(['kds'], ['manage_orders']);
    expect(await screen.findByText('Data transaksi tersimpan di database.')).toBeInTheDocument();
    expect(screen.queryByText(/menu.*\(CSV\)/)).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Unduh template' })).not.toBeInTheDocument();
  });
});
