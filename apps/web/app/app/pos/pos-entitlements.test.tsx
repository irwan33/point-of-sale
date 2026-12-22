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
    // Ringkasan total, diskon, dan catatan ada di popup pembayaran, bukan di lembar order.
    expect(dialog).not.toHaveTextContent('Total pembayaran');
    fireEvent.change(screen.getByLabelText('Tipe pesanan'), { target: { value: 'TAKEAWAY' } });
    fireEvent.click(screen.getByRole('button', { name: /Lanjut (ke p|P)embayaran/ }));
    const payment = await screen.findByRole('dialog', { name: 'Lanjut ke pembayaran' });
    expect(payment).toHaveTextContent(/Total pembayaran\s*Rp\s?28\.000/);
    expect(screen.getByLabelText('Diskon persen')).toBeInTheDocument();
    expect(screen.getByLabelText('Catatan pesanan')).toBeInTheDocument();
  });

  it('online food: pilih platform ShopeeFood dan platform ikut terkirim saat konfirmasi order', async () => {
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
    asPhone();
    apiFetch.mockImplementation((path: string, init?: { method?: string }) => {
      if (path === '/orders' && init?.method === 'POST') {
        return Promise.resolve({ order: { orderNo: 'POS-1', total: 28000 }, duplicate: false });
      }
      if (path === '/store') return Promise.resolve(store);
      if (path.startsWith('/products')) return Promise.resolve([product]);
      if (path === '/entitlements') return Promise.resolve(entitlements(true));
      return Promise.resolve([]);
    });

    renderPos();
    fireEvent.click(await screen.findByRole('button', { name: 'Tambah Cafe Latte' }));
    await openOrder();
    expect(screen.queryByLabelText('Platform online')).not.toBeInTheDocument();
    fireEvent.change(screen.getByLabelText('Tipe pesanan'), { target: { value: 'ONLINE' } });
    fireEvent.change(screen.getByLabelText('Platform online'), { target: { value: 'SHOPEEFOOD' } });
    expect(screen.getByRole('dialog', { name: 'Order detail' })).toHaveTextContent(
      'Online Food · ShopeeFood',
    );
    fireEvent.click(screen.getByRole('button', { name: /Lanjut (ke p|P)embayaran/ }));
    fireEvent.click(await screen.findByRole('button', { name: 'Konfirmasi order' }));

    await waitFor(() =>
      expect(apiFetch).toHaveBeenCalledWith(
        '/orders',
        expect.objectContaining({
          method: 'POST',
          body: expect.objectContaining({
            type: 'ONLINE',
            onlinePlatform: 'SHOPEEFOOD',
            tableId: undefined,
          }),
        }),
      ),
    );
  });

  it('online food: service fee Rp atau % menggantikan layanan toko, tidak dipajaki, dan ikut terkirim', async () => {
    const product = {
      id: 'p1',
      name: 'Cafe Latte',
      description: '',
      imageUrl: '',
      price: 20000,
      isActive: true,
      publishedChannels: { POS: true },
      stockStatus: 'OK',
      capacity: 34,
      category: { name: 'Coffee' },
      modifiers: [],
    };
    const taxed = { ...store, settings: { ...store.settings, serviceRate: 5, taxRate: 10, taxName: 'PB1', rounding: 0 } };
    asPhone();
    apiFetch.mockImplementation((path: string, init?: { method?: string }) => {
      if (path === '/orders' && init?.method === 'POST') {
        return Promise.resolve({ order: { orderNo: 'POS-1', total: 25000 }, duplicate: false });
      }
      if (path === '/store') return Promise.resolve(taxed);
      if (path.startsWith('/products')) return Promise.resolve([product]);
      if (path === '/entitlements') return Promise.resolve(entitlements(true));
      return Promise.resolve([]);
    });

    renderPos();
    fireEvent.click(await screen.findByRole('button', { name: 'Tambah Cafe Latte' }));
    await openOrder();
    fireEvent.change(screen.getByLabelText('Tipe pesanan'), { target: { value: 'ONLINE' } });
    fireEvent.click(screen.getByRole('button', { name: /Lanjut (ke p|P)embayaran/ }));
    await screen.findByRole('button', { name: 'Konfirmasi order' });
    expect(screen.queryByText(/Layanan \(5%\)/)).not.toBeInTheDocument();

    // 20.000 + PB1 10% 2.000 + fee 10% 2.000 = 24.000
    fireEvent.change(screen.getByLabelText('Service fee'), { target: { value: '10' } });
    expect(screen.getByText('Service fee (10%)')).toBeInTheDocument();
    expect(screen.getByText('Total pembayaran').parentElement).toHaveTextContent('Rp24.000');

    // Rp 3.000: 20.000 + 2.000 + 3.000 = 25.000
    fireEvent.click(screen.getByRole('button', { name: 'Rp' }));
    fireEvent.change(screen.getByLabelText('Service fee'), { target: { value: '3000' } });
    expect(screen.getByText('Total pembayaran').parentElement).toHaveTextContent('Rp25.000');
    fireEvent.click(screen.getByRole('button', { name: 'Konfirmasi order' }));

    await waitFor(() =>
      expect(apiFetch).toHaveBeenCalledWith(
        '/orders',
        expect.objectContaining({
          body: expect.objectContaining({ type: 'ONLINE', serviceFee: { type: 'AMOUNT', value: 3000 } }),
        }),
      ),
    );
  });

  it('komplimen: hanya tampil bila aktif, total Rp0, alasan wajib dan ikut terkirim', async () => {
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
    let currentStore: typeof store = store;
    asPhone();
    apiFetch.mockImplementation((path: string, init?: { method?: string }) => {
      if (path === '/orders' && init?.method === 'POST') {
        return Promise.resolve({ order: { orderNo: 'POS-2', total: 0 }, duplicate: false });
      }
      if (path === '/store') return Promise.resolve(currentStore);
      if (path.startsWith('/products')) return Promise.resolve([product]);
      if (path === '/entitlements') return Promise.resolve(entitlements(true));
      return Promise.resolve([]);
    });

    const first = renderPos();
    fireEvent.click(await screen.findByRole('button', { name: 'Tambah Cafe Latte' }));
    await openOrder();
    fireEvent.change(screen.getByLabelText('Tipe pesanan'), { target: { value: 'TAKEAWAY' } });
    fireEvent.click(screen.getByRole('button', { name: /Lanjut (ke p|P)embayaran/ }));
    await screen.findByRole('dialog', { name: 'Lanjut ke pembayaran' });
    expect(screen.queryByRole('button', { name: 'Komplimen' })).not.toBeInTheDocument();
    first.unmount();

    currentStore = {
      ...store,
      settings: { paymentMethods: { ...store.settings.paymentMethods, COMPLIMENT: true } },
    } as typeof store;
    renderPos();
    fireEvent.click(await screen.findByRole('button', { name: 'Tambah Cafe Latte' }));
    await openOrder();
    fireEvent.change(screen.getByLabelText('Tipe pesanan'), { target: { value: 'TAKEAWAY' } });
    fireEvent.click(screen.getByRole('button', { name: /Lanjut (ke p|P)embayaran/ }));
    const payment = await screen.findByRole('dialog', { name: 'Lanjut ke pembayaran' });
    fireEvent.click(screen.getByRole('button', { name: 'Komplimen' }));
    expect(payment).toHaveTextContent('Komplimen (100%)');
    expect(payment).toHaveTextContent(/Total pembayaran\s*Rp0/);
    expect(screen.getByRole('button', { name: 'Konfirmasi order' })).toBeDisabled();
    fireEvent.change(screen.getByLabelText('Alasan komplimen'), { target: { value: 'Tamu pemilik' } });
    fireEvent.click(screen.getByRole('button', { name: 'Konfirmasi order' }));

    await waitFor(() =>
      expect(apiFetch).toHaveBeenCalledWith(
        '/orders',
        expect.objectContaining({
          method: 'POST',
          body: expect.objectContaining({
            paymentMethod: 'COMPLIMENT',
            complimentReason: 'Tamu pemilik',
          }),
        }),
      ),
    );
  });
});

describe('POS: meja yang masih open order', () => {
  it('memilih meja dengan open order menampilkan nomornya dan tombol menambah ke pesanan itu', async () => {
    apiFetch.mockImplementation((path: string) => {
      if (path === '/store') return Promise.resolve(store);
      if (path.startsWith('/products')) return Promise.resolve([]);
      if (path === '/entitlements') return Promise.resolve(entitlements(true));
      if (path.startsWith('/tables')) return Promise.resolve([{ id: 't1', name: 'Meja 01', isActive: true }]);
      if (path.startsWith('/orders?tableId=t1')) {
        return Promise.resolve([{ orderNo: 'POS-5', type: 'DINE_IN', status: 'CONFIRMED', paymentStatus: 'UNPAID' }]);
      }
      return Promise.resolve([]);
    });

    renderPos();
    fireEvent.change(await screen.findByLabelText('Meja'), { target: { value: 't1' } });
    expect(await screen.findByText(/Meja ini masih open order/)).toHaveTextContent('#POS-5');
    expect(screen.getByRole('button', { name: /^Tambah Pesanan/ })).toBeInTheDocument();
    expect(apiFetch).toHaveBeenCalledWith('/orders?tableId=t1&paymentStatus=UNPAID&limit=10');
  });

  it('meja tanpa open order tetap membuat pesanan baru', async () => {
    apiFetch.mockImplementation((path: string) => {
      if (path === '/store') return Promise.resolve(store);
      if (path.startsWith('/products')) return Promise.resolve([]);
      if (path === '/entitlements') return Promise.resolve(entitlements(true));
      if (path.startsWith('/tables')) return Promise.resolve([{ id: 't1', name: 'Meja 01', isActive: true }]);
      return Promise.resolve([]);
    });

    renderPos();
    fireEvent.change(await screen.findByLabelText('Meja'), { target: { value: 't1' } });
    await waitFor(() => expect(apiFetch).toHaveBeenCalledWith('/orders?tableId=t1&paymentStatus=UNPAID&limit=10'));
    expect(screen.queryByText(/Meja ini masih open order/)).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: /^Lanjut ke pembayaran/ })).toBeInTheDocument();
  });
});
