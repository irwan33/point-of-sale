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

function sentBody() {
  const call = apiFetch.mock.calls.find(
    ([path, init]) => path === '/orders' && (init as { method?: string })?.method === 'POST',
  );
  return (call?.[1] as { body: Record<string, unknown> } | undefined)?.body;
}

describe('POS: ongkir pesanan Delivery (P-011a)', () => {
  it('100.000 - 10% + ongkir "12.000" = 102.000, baris Ongkir terpisah, POST membawa 12000', async () => {
    const payment = await openPayment('DELIVERY');
    fireEvent.change(screen.getByLabelText('Diskon persen'), { target: { value: '10' } });
    fireEvent.change(screen.getByLabelText('Ongkir (Rp)'), { target: { value: '12.000' } });
    expect(payment).toHaveTextContent(/Ongkir\s*Rp\s?12\.000/);
    expect(payment).toHaveTextContent(/Total pembayaran\s*Rp\s?102\.000/);
    fireEvent.click(screen.getByRole('button', { name: 'Konfirmasi order' }));
    await waitFor(() => expect(sentBody()).toMatchObject({ type: 'DELIVERY', shippingAmount: 12000, discountPercent: 10 }));
  });

  it.each(['12.500,5', '12rb', '-1', '12.5'])('"%s" ditolak dengan pesan dan konfirmasi terkunci', async (value) => {
    const payment = await openPayment('DELIVERY');
    fireEvent.change(screen.getByLabelText('Ongkir (Rp)'), { target: { value } });
    expect(screen.getByRole('alert')).toHaveTextContent('Ongkir harus Rupiah bulat');
    expect(payment).not.toHaveTextContent(/Ongkir\s*Rp/);
    expect(payment).toHaveTextContent(/Total pembayaran\s*Rp\s?100\.000/);
    expect(screen.getByRole('button', { name: 'Konfirmasi order' })).toBeDisabled();
  });

  it('kosong = 0: tanpa baris Ongkir dan POST shippingAmount 0', async () => {
    const payment = await openPayment('DELIVERY');
    expect(payment).not.toHaveTextContent(/Ongkir\s*Rp/);
    fireEvent.click(screen.getByRole('button', { name: 'Konfirmasi order' }));
    await waitFor(() => expect(sentBody()).toMatchObject({ shippingAmount: 0 }));
  });

  it('tipe lain tidak menampilkan isian ongkir', async () => {
    await openPayment('TAKEAWAY');
    expect(screen.queryByLabelText('Ongkir (Rp)')).not.toBeInTheDocument();
  });

  it('ganti tipe mengosongkan ongkir', async () => {
    await openPayment('DELIVERY');
    fireEvent.change(screen.getByLabelText('Ongkir (Rp)'), { target: { value: '12000' } });
    fireEvent.click(screen.getByRole('button', { name: 'Kembali' }));
    fireEvent.change(await screen.findByLabelText('Tipe pesanan'), { target: { value: 'TAKEAWAY' } });
    fireEvent.change(screen.getByLabelText('Tipe pesanan'), { target: { value: 'DELIVERY' } });
    fireEvent.click(screen.getByRole('button', { name: /Lanjut (ke p|P)embayaran/ }));
    await screen.findByRole('dialog', { name: 'Lanjut ke pembayaran' });
    expect(screen.getByLabelText('Ongkir (Rp)')).toHaveValue('');
  });

  it('komplimen dengan ongkir diblokir', async () => {
    await openPayment('DELIVERY');
    fireEvent.change(screen.getByLabelText('Ongkir (Rp)'), { target: { value: '12000' } });
    fireEvent.click(screen.getByRole('button', { name: /Komplimen/ }));
    fireEvent.change(screen.getByLabelText('Alasan komplimen'), { target: { value: 'tamu pemilik' } });
    expect(screen.getByRole('alert')).toHaveTextContent('Komplimen tidak memakai ongkir');
    expect(screen.getByRole('button', { name: 'Konfirmasi order' })).toBeDisabled();
  });
});
