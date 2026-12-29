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

const opt = (id: string, name: string, price: number, groupId: string | null, sortOrder: number) => ({
  id,
  name,
  price,
  groupId,
  sortOrder,
  isActive: true,
  effects: [],
});

const base = {
  description: '',
  imageUrl: '',
  isActive: true,
  publishedChannels: { POS: true },
  stockStatus: 'AVAILABLE',
  capacity: null,
  category: { name: 'Steak' },
};

const steak = {
  ...base,
  id: 'p1',
  name: 'Steak Sirloin',
  price: 80000,
  // Urutan sengaja diacak: tampilan mengikuti sortOrder grup dan pilihan.
  modifierGroups: [
    { id: 'gs', name: 'Sambal', minSelect: 1, maxSelect: 2, sortOrder: 2 },
    { id: 'gk', name: 'Saus steak', minSelect: 1, maxSelect: 1, sortOrder: 1 },
  ],
  modifiers: [
    opt('up', 'Upgrade saus', 7000, null, 0),
    opt('p', 'P', 0, 'gs', 2),
    opt('sp', 'SP', 0, 'gs', 0),
    opt('s', 'S', 0, 'gs', 1),
    opt('bp', 'Black pepper', 0, 'gk', 0),
    opt('mr', 'Mushroom', 0, 'gk', 1),
  ],
  modifiersIncomplete: false,
};

const incomplete = { ...base, id: 'p2', name: 'Steak Crispy', price: 85000, modifiers: [], modifiersIncomplete: true };

afterEach(() => {
  cleanup();
  apiFetch.mockReset();
});

async function renderPos() {
  apiFetch.mockImplementation((path: string) => {
    if (path === '/store') return Promise.resolve(store);
    if (path.startsWith('/products')) return Promise.resolve([steak, incomplete]);
    if (path === '/entitlements') return Promise.resolve({ features: { qr: false, mod: true } });
    return Promise.resolve([]);
  });
  const client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  render(
    <QueryClientProvider client={client}>
      <ToastProvider>
        <PosPage />
      </ToastProvider>
    </QueryClientProvider>,
  );
  await screen.findByRole('button', { name: 'Tambah Steak Sirloin' });
  // Fitur mod dimuat terpisah; tanpa fitur itu ketukan langsung menambah baris, jadi tunggu dulu.
  await waitFor(() => expect(apiFetch).toHaveBeenCalledWith('/entitlements'));
  await new Promise((resolve) => setTimeout(resolve, 0));
  fireEvent.click(screen.getByRole('button', { name: 'Tambah Steak Sirloin' }));
  expect(screen.queryByLabelText('Jumlah Steak Sirloin')).not.toBeInTheDocument();
  return screen.getByRole('dialog');
}

function addSteak(order: string[], quantity = 1) {
  fireEvent.click(screen.getByRole('button', { name: 'Tambah Steak Sirloin' }));
  const dialog = screen.getByRole('dialog');
  for (const name of order) fireEvent.click(within(dialog).getByLabelText(new RegExp(`^${name}`)));
  for (let i = 1; i < quantity; i += 1) fireEvent.click(within(dialog).getByRole('button', { name: '+' }));
  fireEvent.click(within(dialog).getByRole('button', { name: 'Tambah ke order' }));
}

describe('POS: grup pilihan', () => {
  it('grup tampil berurutan dengan keterangan; saus radio, sambal berbatas 2', async () => {
    const dialog = await renderPos();
    const groups = within(dialog).getAllByRole('group');
    expect(groups.map((group) => group.querySelector('legend')?.textContent)).toEqual([
      'Saus steak · Wajib pilih 1',
      'Sambal · Pilih 1 sampai 2',
      'Tambahan',
    ]);
    expect(within(groups[1]!).getAllByRole('checkbox').map((box) => box.parentElement?.textContent)).toEqual(['SP', 'S', 'P']);

    fireEvent.click(within(dialog).getByRole('radio', { name: 'Black pepper' }));
    fireEvent.click(within(dialog).getByRole('radio', { name: 'Mushroom' }));
    expect(within(dialog).getByRole('radio', { name: 'Black pepper' })).not.toBeChecked();
    expect(within(dialog).getByRole('radio', { name: 'Mushroom' })).toBeChecked();

    fireEvent.click(within(dialog).getByRole('checkbox', { name: 'SP' }));
    fireEvent.click(within(dialog).getByRole('checkbox', { name: 'P' }));
    expect(within(dialog).getByRole('checkbox', { name: 'S' })).toBeDisabled();
    fireEvent.click(within(dialog).getByRole('checkbox', { name: 'P' }));
    expect(within(dialog).getByRole('checkbox', { name: 'S' })).toBeEnabled();
    // Rp0 tanpa harga, berbayar "+Rp7.000".
    expect(within(dialog).getByText('+Rp7.000')).toBeInTheDocument();
    expect(within(dialog).queryByText('+Rp0')).not.toBeInTheDocument();
  });

  it('Tambah nonaktif sampai grup wajib terpenuhi, pesan menyebut grup yang kurang', async () => {
    const dialog = await renderPos();
    const add = within(dialog).getByRole('button', { name: 'Tambah ke order' });
    expect(add).toBeDisabled();
    expect(within(dialog).getByText(/Saus steak: pilih tepat 1 · Sambal: pilih 1 sampai 2/)).toBeInTheDocument();
    fireEvent.click(within(dialog).getByRole('radio', { name: 'Black pepper' }));
    expect(add).toBeDisabled();
    expect(within(dialog).queryByText(/Saus steak: pilih tepat 1/)).not.toBeInTheDocument();
    fireEvent.click(within(dialog).getByRole('checkbox', { name: 'SP' }));
    expect(add).toBeEnabled();
  });

  it('2 x (80.000 + 0 + 0 + 7.000) = Rp174.000; urutan pilih berbeda masuk satu baris', async () => {
    const dialog = await renderPos();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Batal' }));

    addSteak(['Black pepper', 'P', 'SP', 'Upgrade saus'], 2);
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    const line = () => screen.getByLabelText('Jumlah Steak Sirloin').closest('li')!;
    expect(within(line()).getByText('Rp174.000')).toBeInTheDocument();
    expect(within(line()).getByText('Saus steak: Black pepper · Sambal: SP, P · Upgrade saus')).toBeInTheDocument();

    addSteak(['Upgrade saus', 'SP', 'P', 'Black pepper']);
    expect(screen.getAllByLabelText('Jumlah Steak Sirloin')).toHaveLength(1);
    expect(screen.getByLabelText('Jumlah Steak Sirloin')).toHaveTextContent('3');

    addSteak(['Black pepper', 'SP']);
    expect(screen.getAllByLabelText('Jumlah Steak Sirloin')).toHaveLength(2);
  });

  it('harga di dialog = produk + pilihan x jumlah', async () => {
    const dialog = await renderPos();
    fireEvent.click(within(dialog).getByLabelText(/^Upgrade saus/));
    fireEvent.click(within(dialog).getByRole('button', { name: '+' }));
    expect(within(dialog).getByLabelText('Harga item')).toHaveTextContent('Rp174.000');
  });

  it('produk "Pilihan menu belum lengkap" tidak bisa ditambahkan', async () => {
    await renderPos();
    expect(screen.queryByRole('button', { name: 'Tambah Steak Crispy' })).not.toBeInTheDocument();
  });
});
