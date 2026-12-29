import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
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

// Produk tanpa modifier: satu ketukan langsung masuk keranjang.
const product = {
  id: 'p1',
  name: 'Steak Sirloin',
  description: '',
  imageUrl: '',
  price: 90000,
  isActive: true,
  publishedChannels: { POS: true },
  stockStatus: 'OK',
  capacity: 34,
  category: { name: 'Steak' },
  modifiers: [],
};

afterEach(() => {
  cleanup();
  apiFetch.mockReset();
});

// Tampilan tablet/desktop (tanpa matchMedia): keranjang di panel samping.
async function renderPos() {
  apiFetch.mockImplementation((path: string, init?: { method?: string }) => {
    if (path === '/orders' && init?.method === 'POST') {
      return Promise.resolve({ order: { orderNo: 'POS-1', total: 0 }, duplicate: false });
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
  fireEvent.click(await screen.findByRole('button', { name: 'Tambah Steak Sirloin' }));
}

const lines = () => screen.getAllByRole('button', { name: 'Catatan Steak Sirloin' });
const quantities = () =>
  screen.getAllByLabelText('Jumlah Steak Sirloin').map((node) => Number(node.textContent));

function writeNote(lineIndex: number, value: string) {
  fireEvent.click(lines()[lineIndex]!);
  const input = screen.getByLabelText('Isi catatan Steak Sirloin');
  fireEvent.change(input, { target: { value } });
  fireEvent.click(screen.getByRole('button', { name: 'Simpan' }));
}

describe('POS: catatan per item di baris keranjang', () => {
  it('menambah catatan pada baris, dipangkas, kolom maks 120', async () => {
    await renderPos();
    fireEvent.click(lines()[0]!);
    expect(screen.getByLabelText('Isi catatan Steak Sirloin')).toHaveAttribute('maxLength', '120');
    fireEvent.change(screen.getByLabelText('Isi catatan Steak Sirloin'), {
      target: { value: '  matang  ' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Simpan' }));
    const line = screen.getByLabelText('Jumlah Steak Sirloin').closest('li')!;
    expect(within(line).getByText('matang')).toBeInTheDocument();
    expect(within(line).getByRole('button', { name: 'Catatan Steak Sirloin' })).toHaveTextContent(
      'Ubah catatan',
    );
  });

  it('mengubah catatan lalu menghapusnya; hanya spasi = kosong', async () => {
    await renderPos();
    writeNote(0, 'matang');
    writeNote(0, 'setengah matang');
    expect(screen.getByText('setengah matang')).toBeInTheDocument();
    expect(screen.queryByText('matang')).not.toBeInTheDocument();

    fireEvent.click(lines()[0]!);
    fireEvent.click(screen.getByRole('button', { name: 'Hapus' }));
    expect(screen.queryByText('setengah matang')).not.toBeInTheDocument();
    expect(lines()[0]).toHaveTextContent('+ Catatan');

    writeNote(0, '   ');
    expect(lines()[0]).toHaveTextContent('+ Catatan');
  });

  it('ketuk produk lagi masuk ke baris tanpa catatan, bukan baris bercatatan', async () => {
    await renderPos();
    writeNote(0, 'matang');
    fireEvent.click(screen.getByRole('button', { name: 'Tambah Steak Sirloin' }));
    fireEvent.click(screen.getByRole('button', { name: 'Tambah Steak Sirloin' }));
    expect(quantities()).toEqual([1, 2]);
    const [noted, plain] = screen.getAllByLabelText('Jumlah Steak Sirloin').map((n) => n.closest('li')!);
    expect(noted).toHaveTextContent('matang');
    expect(plain).not.toHaveTextContent('matang');
  });

  it('catatan dibuat sama dengan baris lain: digabung, jumlah dijumlah, total item tetap', async () => {
    await renderPos();
    writeNote(0, 'matang');
    fireEvent.click(screen.getByRole('button', { name: 'Tambah Steak Sirloin' }));
    fireEvent.click(screen.getByRole('button', { name: 'Tambah Steak Sirloin' }));
    expect(quantities()).toEqual([1, 2]);

    writeNote(1, ' matang ');
    expect(quantities()).toEqual([3]);
    expect(screen.getByText('matang')).toBeInTheDocument();

    // Mengosongkan catatan baris tunggal tidak menggabung apa pun; jumlah tetap 3.
    fireEvent.click(lines()[0]!);
    fireEvent.click(screen.getByRole('button', { name: 'Hapus' }));
    expect(quantities()).toEqual([3]);
  });

  it('catatan ikut terkirim per baris saat konfirmasi order', async () => {
    await renderPos();
    writeNote(0, 'tanpa bawang');
    fireEvent.click(screen.getByRole('button', { name: /Lanjut ke pembayaran/ }));
    fireEvent.click(await screen.findByRole('button', { name: 'Konfirmasi order' }));
    await waitFor(() => {
      const call = apiFetch.mock.calls.find(
        ([path, init]) => path === '/orders' && (init as { method?: string })?.method === 'POST',
      );
      expect((call?.[1] as { body: { lines: unknown[] } }).body.lines).toEqual([
        expect.objectContaining({ productId: 'p1', quantity: 1, note: 'tanpa bawang' }),
      ]);
    });
  });
});
