import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { ToastProvider } from '@pos/ui';

const apiFetch = vi.hoisted(() => vi.fn());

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
  useEntitlements: () => ({ data: undefined }),
}));
vi.mock('@/components/providers/auth-provider', () => ({
  useAuth: () => ({
    staff: { id: 'staff-1', name: 'Pemilik', role: 'OWNER', permissions: ['manage_settings'] },
  }),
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

describe('Pengaturan: metode pembayaran kasir', () => {
  it('mengaktifkan Komplimen mengirim paymentMethods ke PATCH /store/settings', async () => {
    apiFetch.mockImplementation((path: string, init?: { method?: string }) => {
      if (path === '/store/settings' && init?.method === 'PATCH') {
        return Promise.resolve({ ...store.settings, paymentMethods: { ...paymentMethods, COMPLIMENT: true } });
      }
      if (path === '/store') return Promise.resolve(store);
      return Promise.resolve([]);
    });

    const client = new QueryClient({
      defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
    });
    render(
      <QueryClientProvider client={client}>
        <ToastProvider>
          <SettingsPage />
        </ToastProvider>
      </QueryClientProvider>,
    );

    fireEvent.click(await screen.findByText('Pembayaran dan pajak'));
    fireEvent.click(await screen.findByLabelText('Metode Komplimen'));

    await waitFor(() =>
      expect(apiFetch).toHaveBeenCalledWith('/store/settings', {
        method: 'PATCH',
        body: { paymentMethods: { ...paymentMethods, COMPLIMENT: true } },
      }),
    );
  });
});
