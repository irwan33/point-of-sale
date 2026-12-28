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
  settings: { paymentMethods: { CASH: true, QRIS: true, CARD: true, UNPAID: true } },
  operatingStatus: { isOpen: true, todayCloseTime: '22:00' },
};

const product = {
  id: 'p1',
  name: 'Cafe Latte',
  description: '',
  imageUrl: '',
  price: 28000,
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

// Lebar ponsel, satu Cafe Latte Rp28.000, takeaway, lalu buka popup pembayaran.
async function openPayment() {
  vi.stubGlobal('matchMedia', (query: string) => ({
    matches: query.includes('max-width'),
    media: query,
    addEventListener: () => undefined,
    removeEventListener: () => undefined,
  }));
  apiFetch.mockImplementation((path: string, init?: { method?: string }) => {
    if (path === '/orders' && init?.method === 'POST') {
      return Promise.resolve({ order: { orderNo: 'POS-1', total: 25200 }, duplicate: false });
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
  fireEvent.change(await screen.findByLabelText('Tipe pesanan'), { target: { value: 'TAKEAWAY' } });
  fireEvent.click(screen.getByRole('button', { name: /Lanjut (ke p|P)embayaran/ }));
  return screen.findByRole('dialog', { name: 'Lanjut ke pembayaran' });
}

function sentDiscount() {
  const call = apiFetch.mock.calls.find(
    ([path, init]) => path === '/orders' && (init as { method?: string })?.method === 'POST',
  );
  return (call?.[1] as { body: { discountPercent: number } } | undefined)?.body.discountPercent;
}

describe('POS: diskon langsung berlaku saat diketik', () => {
  it('ketik 10 lalu langsung konfirmasi: ringkasan dan POST memakai 10%', async () => {
    const payment = await openPayment();
    expect(screen.queryByRole('button', { name: 'Diskon %' })).not.toBeInTheDocument();
    fireEvent.change(screen.getByLabelText('Diskon persen'), { target: { value: '10' } });
    expect(payment).toHaveTextContent(/Diskon \(10%\)\s*- Rp\s?2\.800/);
    expect(payment).toHaveTextContent(/Total pembayaran\s*Rp\s?25\.200/);
    fireEvent.click(screen.getByRole('button', { name: 'Konfirmasi order' }));
    await waitFor(() => expect(sentDiscount()).toBe(10));
  });

  it('ketik 150 dipakai 100 dan blur merapikan input', async () => {
    const payment = await openPayment();
    const input = screen.getByLabelText('Diskon persen');
    fireEvent.change(input, { target: { value: '150' } });
    expect(payment).toHaveTextContent(/Diskon \(100%\)\s*- Rp\s?28\.000/);
    fireEvent.blur(input);
    expect(input).toHaveValue(100);
    fireEvent.click(screen.getByRole('button', { name: 'Konfirmasi order' }));
    await waitFor(() => expect(sentDiscount()).toBe(100));
  });

  it.each(['-5', ''])('ketik "%s" dipakai 0', async (value) => {
    const payment = await openPayment();
    const input = screen.getByLabelText('Diskon persen');
    fireEvent.change(input, { target: { value: '10' } });
    fireEvent.change(input, { target: { value } });
    expect(payment).toHaveTextContent(/Diskon \(0%\)/);
    fireEvent.blur(input);
    expect(input).toHaveValue(0);
    fireEvent.click(screen.getByRole('button', { name: 'Konfirmasi order' }));
    await waitFor(() => expect(sentDiscount()).toBe(0));
  });
});
