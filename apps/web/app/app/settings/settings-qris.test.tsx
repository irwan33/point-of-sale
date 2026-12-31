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

const PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==';

function renderSettings(qris: { imageUrl: string | null }) {
  apiFetch.mockImplementation((path: string, init?: { method?: string }) => {
    if (path === '/store/qris' && init?.method === 'DELETE') return Promise.resolve({ imageUrl: null });
    if (path === '/store/qris') return Promise.resolve(qris);
    if (path === '/store') return Promise.resolve(store);
    return Promise.resolve([]);
  });
  const client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  render(
    <QueryClientProvider client={client}>
      <ToastProvider>
        <SettingsPage />
      </ToastProvider>
    </QueryClientProvider>,
  );
}

describe('Pengaturan: foto QRIS', () => {
  it('belum ada foto: pesan kosong, tombol unggah, tanpa tombol hapus', async () => {
    renderSettings({ imageUrl: null });
    fireEvent.click(await screen.findByText('Pembayaran dan pajak'));
    expect(await screen.findByText('Belum ada foto QRIS.')).toBeInTheDocument();
    expect(screen.getByText('Unggah foto QRIS')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Hapus' })).not.toBeInTheDocument();
  });

  it('ada foto: tampil, bisa diganti, dan Hapus memanggil DELETE /store/qris', async () => {
    renderSettings({ imageUrl: PNG });
    fireEvent.click(await screen.findByText('Pembayaran dan pajak'));
    expect(await screen.findByAltText('Foto QRIS toko')).toHaveAttribute('src', PNG);
    expect(screen.getByText('Ganti foto QRIS')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Hapus' }));
    await waitFor(() => expect(apiFetch).toHaveBeenCalledWith('/store/qris', { method: 'DELETE' }));
    expect(await screen.findByText('Belum ada foto QRIS.')).toBeInTheDocument();
  });
});
