import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { ToastProvider } from '@pos/ui';

import type { ModifierGroupResponse } from '@pos/shared';

import type { ModifierDto, ProductDto } from '@/lib/types';

const apiFetch = vi.hoisted(() => vi.fn());
const apiFetchResult = vi.hoisted(() => vi.fn());

vi.mock('@/lib/api', async () => {
  const original = (await vi.importActual('@/lib/api')) as Record<string, unknown>;
  return {
    ...original,
    apiFetch: (...args: unknown[]) => apiFetch(...args),
    apiFetchResult: (...args: unknown[]) => apiFetchResult(...args),
  };
});

vi.mock('@/components/providers/auth-provider', () => ({
  useAuth: () => ({
    staff: { id: 'staff-1', tenantId: 't1', role: 'OWNER', permissions: ['manage_products'] },
  }),
}));

import { ModifierManager, groupRuleLabel, parseRupiah } from './modifier-manager';

const mod = (id: string, name: string, price: number, isActive = true): ModifierDto => ({
  id,
  name,
  price,
  isActive,
  effects: [],
});
const prod = (id: string, name: string, modifiers: ModifierDto[]): ProductDto =>
  ({ id, name, isActive: true, modifiers }) as ProductDto;

const keju = mod('m1', 'Keju', 5000);
const sambal = mod('m2', 'Sambal', 0, false);
const other = mod('m9', 'Telur', 3000);

function setup(products: ProductDto[] = [], groups: ModifierGroupResponse[] = []) {
  apiFetchResult.mockImplementation((path: string) => {
    if (path.startsWith('/modifier-groups')) {
      return Promise.resolve({ data: groups, meta: { page: 1, limit: 100, total: groups.length, totalPages: 1 } });
    }
    if (path.startsWith('/modifiers')) {
      return Promise.resolve({ data: [sambal, keju], meta: { page: 1, limit: 100, total: 2, totalPages: 1 } });
    }
    if (path.startsWith('/products')) {
      return Promise.resolve({ data: products, meta: { page: 1, limit: 100, total: products.length, totalPages: 1 } });
    }
    return Promise.resolve({ data: [] });
  });
  apiFetch.mockResolvedValue({});
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const user = userEvent.setup();
  render(
    <QueryClientProvider client={client}>
      <ToastProvider>
        <ModifierManager open onClose={() => undefined} />
      </ToastProvider>
    </QueryClientProvider>,
  );
  return user;
}

afterEach(() => {
  cleanup();
  apiFetch.mockReset();
  apiFetchResult.mockReset();
});

describe('parseRupiah', () => {
  it('menerima Rupiah bulat dan menolak desimal, koma, minus', () => {
    expect(parseRupiah('12.500')).toEqual({ value: 12500 });
    expect(parseRupiah('0')).toEqual({ value: 0 });
    expect(parseRupiah('1.000.000')).toEqual({ value: 1000000 });
    for (const bad of ['12.5', '-1', '12,5', '', '1.50', 'abc', '1e3']) {
      expect(parseRupiah(bad)).toHaveProperty('error');
    }
  });
});

describe('ModifierManager', () => {
  it('menampilkan semua tambahan termasuk nonaktif, urut nama', async () => {
    setup();
    const list = await screen.findByRole('list', { name: 'Daftar tambahan' });
    const items = within(list).getAllByRole('listitem');
    expect(items.map((item) => item.textContent)).toEqual([
      expect.stringContaining('Keju'),
      expect.stringContaining('Sambal'),
    ]);
    expect(within(items[1]!).getByText('Nonaktif')).toBeInTheDocument();
    expect(apiFetchResult).toHaveBeenCalledWith('/modifiers?page=1&limit=100');
  });

  it('membuat tambahan dengan "12.500" mengirim 12500', async () => {
    const user = setup();
    await user.click(await screen.findByRole('button', { name: '+ Tambahan baru' }));
    await user.type(screen.getByLabelText('Nama tambahan'), 'Extra telur');
    await user.type(screen.getByLabelText(/Harga/), '12.500');
    await user.click(screen.getByRole('button', { name: 'Simpan tambahan' }));
    await waitFor(() =>
      expect(apiFetch).toHaveBeenCalledWith('/modifiers', {
        method: 'POST',
        body: { name: 'Extra telur', price: 12500, isActive: true },
      }),
    );
  });

  it.each(['12.5', '-1'])('harga "%s" ditolak tanpa permintaan', async (value) => {
    const user = setup();
    await user.click(await screen.findByRole('button', { name: '+ Tambahan baru' }));
    await user.type(screen.getByLabelText('Nama tambahan'), 'Extra');
    await user.type(screen.getByLabelText(/Harga/), value);
    await user.click(screen.getByRole('button', { name: 'Simpan tambahan' }));
    expect(await screen.findByText(/Harga harus Rupiah bulat/)).toBeInTheDocument();
    expect(apiFetch).not.toHaveBeenCalled();
  });

  it('ubah nama dan harga memakai PATCH tanpa effects; error server tampil dan isian tetap', async () => {
    const user = setup();
    await user.click(await screen.findByRole('button', { name: 'Ubah Keju' }));
    apiFetch.mockRejectedValueOnce(new Error('Nama tambahan sudah dipakai.'));
    const nameInput = screen.getByLabelText('Nama tambahan');
    await user.clear(nameInput);
    await user.type(nameInput, 'Keju Mozza');
    const priceInput = screen.getByLabelText(/Harga/);
    await user.clear(priceInput);
    await user.type(priceInput, '7.000');
    await user.click(screen.getByRole('button', { name: 'Simpan tambahan' }));
    expect(await screen.findByText('Nama tambahan sudah dipakai.')).toBeInTheDocument();
    expect(screen.getByLabelText('Nama tambahan')).toHaveValue('Keju Mozza');
    expect(apiFetch).toHaveBeenCalledWith('/modifiers/m1', {
      method: 'PATCH',
      body: { name: 'Keju Mozza', price: 7000 },
    });
  });

  it('Batal tidak menyimpan apa pun', async () => {
    const user = setup();
    await user.click(await screen.findByRole('button', { name: 'Ubah Keju' }));
    await user.type(screen.getByLabelText('Nama tambahan'), 'X');
    await user.click(screen.getByRole('button', { name: 'Batal' }));
    expect(apiFetch).not.toHaveBeenCalled();
  });

  it('nonaktifkan memakai DELETE dan aktifkan lagi memakai PATCH isActive true', async () => {
    const user = setup();
    await user.click(await screen.findByRole('button', { name: 'Nonaktifkan Keju' }));
    await waitFor(() => expect(apiFetch).toHaveBeenCalledWith('/modifiers/m1', { method: 'DELETE' }));
    await user.click(screen.getByRole('button', { name: 'Aktifkan lagi Sambal' }));
    await waitFor(() =>
      expect(apiFetch).toHaveBeenCalledWith('/modifiers/m2', { method: 'PATCH', body: { isActive: true } }),
    );
  });

  it('pasang ke 2 produk dan lepas 1 hanya mengirim PUT untuk produk yang berubah', async () => {
    const user = setup([
      prod('p1', 'Nasi Goreng', [other]),
      prod('p2', 'Mie Goreng', []),
      prod('p3', 'Burger', [keju, other]),
      prod('p4', 'Kopi', [keju]),
    ]);
    const attach = await screen.findByRole('button', { name: 'Pasang Keju ke produk' });
    await waitFor(() => expect(attach).toBeEnabled());
    await user.click(attach);
    expect(screen.getByText(/Harga baru hanya berlaku untuk pesanan berikutnya/)).toBeInTheDocument();
    await user.click(screen.getByLabelText('Nasi Goreng'));
    await user.click(screen.getByLabelText('Mie Goreng'));
    await user.click(screen.getByLabelText('Burger'));
    await user.click(screen.getByRole('button', { name: 'Simpan pemasangan' }));

    await waitFor(() => expect(apiFetch).toHaveBeenCalledTimes(3));
    expect(apiFetch).toHaveBeenCalledWith('/products/p1/modifiers', { method: 'PUT', body: { modifierIds: ['m9', 'm1'] } });
    expect(apiFetch).toHaveBeenCalledWith('/products/p2/modifiers', { method: 'PUT', body: { modifierIds: ['m1'] } });
    expect(apiFetch).toHaveBeenCalledWith('/products/p3/modifiers', { method: 'PUT', body: { modifierIds: ['m9'] } });
    expect(apiFetch).not.toHaveBeenCalledWith('/products/p4/modifiers', expect.anything());
  });

  it('gagal pasang ke satu produk menampilkan error per produk', async () => {
    const user = setup([prod('p1', 'Nasi Goreng', []), prod('p2', 'Mie Goreng', [])]);
    const attach = await screen.findByRole('button', { name: 'Pasang Keju ke produk' });
    await waitFor(() => expect(attach).toBeEnabled());
    await user.click(attach);
    apiFetch.mockImplementation((path: string) =>
      path === '/products/p2/modifiers' ? Promise.reject(new Error('Koneksi terputus.')) : Promise.resolve({}),
    );
    await user.click(screen.getByLabelText('Nasi Goreng'));
    await user.click(screen.getByLabelText('Mie Goreng'));
    await user.click(screen.getByRole('button', { name: 'Simpan pemasangan' }));
    expect(await screen.findByText('Mie Goreng: Koneksi terputus.')).toBeInTheDocument();
    expect(screen.getByText('Tersimpan')).toBeInTheDocument();
  });
});

const grp = (
  id: string,
  name: string,
  minSelect: number,
  maxSelect: number,
  modifiers: ModifierGroupResponse['modifiers'] = [],
): ModifierGroupResponse => ({
  id,
  name,
  minSelect,
  maxSelect,
  sortOrder: 0,
  isActive: true,
  modifiers,
  createdAt: '',
  updatedAt: '',
});
const member = (id: string, name: string, sortOrder: number) => ({ id, name, price: 0, isActive: true, sortOrder });

describe('ModifierManager: grup pilihan', () => {
  it('label aturan grup', () => {
    expect(groupRuleLabel({ minSelect: 1, maxSelect: 1 })).toBe('Wajib, tepat 1');
    expect(groupRuleLabel({ minSelect: 1, maxSelect: 3 })).toBe('Wajib, pilih 1 sampai 3');
    expect(groupRuleLabel({ minSelect: 0, maxSelect: 2 })).toBe('Opsional, maks 2');
  });

  it('membuat grup minimal 1 maksimal 1 tampil "Wajib, tepat 1" dan mengirim POST', async () => {
    const user = setup();
    await user.click(await screen.findByRole('button', { name: '+ Grup baru' }));
    await user.type(screen.getByLabelText('Nama grup'), 'Saus steak');
    await user.clear(screen.getByLabelText('Minimal'));
    await user.type(screen.getByLabelText('Minimal'), '1');
    expect(screen.getByText('Aturan: Wajib, tepat 1')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Simpan grup' }));
    await waitFor(() =>
      expect(apiFetch).toHaveBeenCalledWith('/modifier-groups', {
        method: 'POST',
        body: { name: 'Saus steak', minSelect: 1, maxSelect: 1, sortOrder: 0, isActive: true },
      }),
    );
  });

  it('minimal 2 maksimal 1 ditolak di klien tanpa permintaan', async () => {
    const user = setup();
    await user.click(await screen.findByRole('button', { name: '+ Grup baru' }));
    await user.type(screen.getByLabelText('Nama grup'), 'Sambal');
    await user.clear(screen.getByLabelText('Minimal'));
    await user.type(screen.getByLabelText('Minimal'), '2');
    await user.click(screen.getByRole('button', { name: 'Simpan grup' }));
    expect(await screen.findByText('Minimal tidak boleh lebih besar dari maksimal')).toBeInTheDocument();
    expect(apiFetch).not.toHaveBeenCalled();
  });

  it('menaruh tambahan ke grup lalu menawarkan pasang ke produk yang memakai grup', async () => {
    const sp = mod('s1', 'SP', 0);
    const user = setup(
      [prod('p1', 'Steak', [sp]), prod('p2', 'Kopi', [])],
      [grp('g1', 'Sambal', 1, 2, [member('s1', 'SP', 0)])],
    );
    const select = await screen.findByLabelText('Grup Keju');
    await user.selectOptions(select, 'g1');
    await waitFor(() =>
      expect(apiFetch).toHaveBeenCalledWith('/modifiers/m1', { method: 'PATCH', body: { groupId: 'g1', sortOrder: 1 } }),
    );
    await user.click(await screen.findByRole('button', { name: 'Pasang ke produk yang memakai grup ini' }));
    expect(screen.getByLabelText('Steak')).toBeChecked();
    expect(screen.getByLabelText('Kopi')).not.toBeChecked();
    await user.click(screen.getByRole('button', { name: 'Simpan pemasangan' }));
    await waitFor(() =>
      expect(apiFetch).toHaveBeenCalledWith('/products/p1/modifiers', { method: 'PUT', body: { modifierIds: ['s1', 'm1'] } }),
    );
  });

  it('menaikkan pilihan dalam grup menyimpan urutan baru', async () => {
    const user = setup([], [grp('g1', 'Sambal', 1, 2, [member('s1', 'SP', 0), member('s2', 'S', 1), member('s3', 'P', 2)])]);
    await user.click(await screen.findByRole('button', { name: 'Naikkan P' }));
    await waitFor(() =>
      expect(apiFetch).toHaveBeenCalledWith('/modifier-groups/g1/modifiers', {
        method: 'PUT',
        body: { modifierIds: ['s1', 's3', 's2'] },
      }),
    );
    expect(screen.getByRole('button', { name: 'Naikkan SP' })).toBeDisabled();
  });

  it('hapus grup berisi ditolak server: pesan "Pindahkan pilihan dulu" tampil', async () => {
    const user = setup([], [grp('g1', 'Sambal', 1, 2, [member('s1', 'SP', 0)])]);
    apiFetch.mockRejectedValueOnce(new Error('Pindahkan pilihan dulu'));
    await user.click(await screen.findByRole('button', { name: 'Hapus grup Sambal' }));
    expect(await screen.findByText('Pindahkan pilihan dulu')).toBeInTheDocument();
    expect(apiFetch).toHaveBeenCalledWith('/modifier-groups/g1', { method: 'DELETE' });
  });

  it('produk dengan modifiersIncomplete ditandai "Pilihan menu belum lengkap"', async () => {
    setup([{ ...prod('p1', 'Steak Crispy', []), modifiersIncomplete: true }]);
    expect(await screen.findByText(/Pilihan menu belum lengkap: Steak Crispy/)).toBeInTheDocument();
  });
});
