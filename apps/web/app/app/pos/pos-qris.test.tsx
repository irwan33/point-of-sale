import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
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

vi.mock('next/navigation', async () => ({
  ...((await vi.importActual('next/navigation')) as Record<string, unknown>),
  useRouter: () => ({ push: vi.fn(), replace: vi.fn() }),
}));
vi.mock('@/components/providers/auth-provider', () => ({
  useAuth: () => ({
    staff: { id: 'staff-1', name: 'Pemilik', role: 'OWNER', permissions: ['view_reports'] },
  }),
}));

import PosPage from './page';

const store = {
  id: 'store-1',
  name: 'Starter Store',
  settings: { paymentMethods: { CASH: true, QRIS: true, CARD: true, UNPAID: true, COMPLIMENT: true } },
  operatingStatus: { isOpen: true, todayCloseTime: '22:00' },
};

let qrisImage: string | null = null;
const PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==';

const product = {
  id: 'p1',
  name: 'Cafe Latte',
  description: '',
  imageUrl: '',
  price: 100000,
  isActive: true,
  publishedChannels: { POS: true },
  stockStatus: 'OK',
  capacity: 34,
  category: { name: 'Coffee' },
  modifiers: [],
};

afterEach(() => {
  vi.unstubAllGlobals();
  cleanup();
  apiFetch.mockReset();
});

// Lebar ponsel, satu produk Rp100.000, pilih tipe, lalu buka popup pembayaran.
async function openPayment(type: string) {
  vi.stubGlobal('matchMedia', (query: string) => ({
    matches: query.includes('max-width'),
    media: query,
    addEventListener: () => undefined,
    removeEventListener: () => undefined,
  }));
  apiFetch.mockImplementation((path: string, init?: { method?: string }) => {
    if (path === '/orders' && init?.method === 'POST') {
      return Promise.resolve({ order: { orderNo: 'POS-1', total: 102000 }, duplicate: false });
    }
    if (path === '/store/qris') return Promise.resolve({ imageUrl: qrisImage });
    if (path === '/store') return Promise.resolve(store);
    if (path.startsWith('/products')) return Promise.resolve([product]);
    if (path === '/entitlements') return Promise.resolve({ features: { qr: false } });
    return Promise.resolve([]);
  });
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  render(
    <QueryClientProvider client={client}>
      <ToastProvider>
        <PosPage />
      </ToastProvider>
    </QueryClientProvider>,
  );
  fireEvent.click(await screen.findByRole('button', { name: 'Tambah Cafe Latte' }));
  fireEvent.click(await screen.findByRole('button', { name: /Order Detail/ }));
  fireEvent.change(await screen.findByLabelText('Tipe pesanan'), { target: { value: type } });
  fireEvent.click(screen.getByRole('button', { name: /Lanjut (ke p|P)embayaran/ }));
  return screen.findByRole('dialog', { name: 'Lanjut ke pembayaran' });
}

describe('POS: foto QRIS di dialog pembayaran', () => {
  it('QRIS dipilih dan foto ada: tampil; tunai: tidak tampil dan /store/qris tidak diminta', async () => {
    qrisImage = PNG;
    const payment = await openPayment('TAKEAWAY');
    expect(screen.queryByAltText('QRIS toko')).not.toBeInTheDocument();
    expect(apiFetch).not.toHaveBeenCalledWith('/store/qris');
    fireEvent.click(screen.getByRole('button', { name: /QRIS/ }));
    expect(await screen.findByAltText('QRIS toko')).toHaveAttribute('src', PNG);
    expect(payment).toHaveTextContent('Tunjukkan ke pelanggan');
    fireEvent.click(screen.getByRole('button', { name: /Tunai/ }));
    expect(screen.queryByAltText('QRIS toko')).not.toBeInTheDocument();
  });

  it('QRIS dipilih tetapi toko belum mengunggah foto: tanpa gambar dan tanpa galat', async () => {
    qrisImage = null;
    await openPayment('TAKEAWAY');
    fireEvent.click(screen.getByRole('button', { name: /QRIS/ }));
    await waitFor(() => expect(apiFetch).toHaveBeenCalledWith('/store/qris'));
    expect(screen.queryByAltText('QRIS toko')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Konfirmasi order' })).toBeEnabled();
  });
});
