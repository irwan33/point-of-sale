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
const auth = vi.hoisted(() => ({ permissions: ['manage_products'] as string[] }));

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
    staff: { id: 'staff-1', tenantId: 't1', role: 'OWNER', permissions: auth.permissions },
  }),
}));

import { ApiError } from '@/lib/api';

import { MenuDetail } from './menu-detail';

type Member = ModifierGroupResponse['modifiers'][number];
const member = (id: string, name: string, price: number, sortOrder: number, isActive = true): Member => ({
  id,
  name,
  price,
  sortOrder,
  isActive,
});
const grp = (id: string, name: string, minSelect: number, maxSelect: number, modifiers: Member[], sortOrder = 0) =>
  ({ id, name, minSelect, maxSelect, sortOrder, isActive: true, modifiers, createdAt: '', updatedAt: '' }) as ModifierGroupResponse;
const linkedOf = (group: ModifierGroupResponse, ids?: string[]): ModifierDto[] =>
  group.modifiers
    .filter((m) => !ids || ids.includes(m.id))
    .map((m) => ({ ...m, groupId: group.id, effects: [] }));
const extra = (id: string, name: string, price: number, isActive = true): ModifierDto => ({
  id,
  name,
  price,
  isActive,
  groupId: null,
  sortOrder: 0,
  effects: [],
});

const saus = grp('g1', 'Saus steak', 1, 1, [member('s1', 'Saus Black Pepper', 0, 0), member('s2', 'Saus Mushroom', 0, 1), member('s3', 'Saus BBQ', 0, 2)], 0);
const level = grp('g3', 'Level pedas', 1, 2, [member('l1', 'SP', 0, 0), member('l2', 'S', 0, 1), member('l3', 'P', 0, 2)], 1);
const nasi = grp('g2', 'Nasi', 0, 1, [member('n1', 'Nasi TO', 5000, 0)], 2);
const sambal = grp('g4', 'Sambal', 0, 2, [member('j1', 'Sambal Ijo', 0, 0)], 3);
const kosong = grp('g5', 'Kosong', 0, 1, [], 4);
const basreng = extra('e1', 'Basreng', 5000);
const kentang = extra('e2', 'Ekstra kentang', 6000, false);
const keju = extra('e3', 'Keju', 3000);

function makeProduct(overrides: Partial<ProductDto> = {}): ProductDto {
  return {
    id: 'p1',
    name: 'Steak Ayam Original',
    price: 30000,
    isActive: true,
    stockStatus: 'AVAILABLE',
    category: { id: 'c1', name: 'Steak' },
    modifiers: [...linkedOf(saus), ...linkedOf(level), ...linkedOf(nasi), basreng, kentang],
    modifierGroups: [saus, level, nasi].map(({ id, name, minSelect, maxSelect, sortOrder }) => ({
      id,
      name,
      minSelect,
      maxSelect,
      sortOrder,
    })),
    modifiersIncomplete: false,
    ...overrides,
  } as ProductDto;
}
const crispy = { id: 'p2', name: 'Steak Crispy', isActive: true, modifiers: [...linkedOf(saus, ['s1']), ...linkedOf(sambal)] } as ProductDto;

const entitlements = (mod: boolean) => ({
  features: { hpp: mod, inv: mod, mod, qr: false, kds: false, web: false, crm: false, exp: false },
});

const page = <T,>(data: T[]) => Promise.resolve({ data, meta: { page: 1, limit: 100, total: data.length, totalPages: 1 } });

interface Db {
  product: ProductDto | Error;
  groups: ModifierGroupResponse[];
}

function setup({ mod = true, permissions = ['manage_products'], db }: { mod?: boolean; permissions?: string[]; db?: Partial<Db> } = {}) {
  auth.permissions = permissions;
  const state: Db = { product: makeProduct(), groups: [saus, level, nasi, sambal, kosong], ...db };
  apiFetch.mockImplementation((path: string, options?: { method?: string }) => {
    if (path === '/entitlements') return Promise.resolve(entitlements(mod));
    if (path === '/products/p1' && !options?.method) {
      return state.product instanceof Error ? Promise.reject(state.product) : Promise.resolve(state.product);
    }
    return Promise.resolve({});
  });
  apiFetchResult.mockImplementation((path: string) => {
    if (path.startsWith('/modifier-groups')) return page(state.groups);
    if (path.startsWith('/modifiers')) return page([basreng, kentang, keju]);
    if (path.startsWith('/products')) return page([state.product as ProductDto, crispy]);
    return page([]);
  });
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const user = userEvent.setup();
  render(
    <QueryClientProvider client={client}>
      <ToastProvider>
        <MenuDetail productId="p1" />
      </ToastProvider>
    </QueryClientProvider>,
  );
  return { user, state };
}

const writes = () => apiFetch.mock.calls.filter(([, options]) => (options as { method?: string } | undefined)?.method);
const preview = () => screen.getByRole('complementary', { name: 'Tampilan di kasir' });
const card = (name: string) => screen.getByRole('listitem', { name: `Grup ${name}` });

afterEach(() => {
  cleanup();
  apiFetch.mockReset();
  apiFetchResult.mockReset();
  vi.restoreAllMocks();
});

describe('Detail menu: data yang sudah ada', () => {
  it('menampilkan grup dengan teks aturan, pilihan, harga, tambahan, dan pemakaian di menu lain tanpa menyimpan apa pun', async () => {
    setup();
    expect(await screen.findByRole('listitem', { name: 'Grup Saus steak' })).toBeInTheDocument();
    expect(within(card('Saus steak')).getByText('Wajib pilih 1')).toBeInTheDocument();
    expect(within(card('Nasi')).getByText('Opsional, maks 1')).toBeInTheDocument();
    expect(within(card('Level pedas')).getByText('Pilih 1 sampai 2')).toBeInTheDocument();
    expect(within(card('Saus steak')).getByText('Dipakai juga di Steak Crispy')).toBeInTheDocument();
    expect(within(card('Saus steak')).getAllByText('Belum terpasang di Steak Crispy')).toHaveLength(2);
    expect(within(card('Nasi')).getByText('+Rp5.000')).toBeInTheDocument();
    expect(screen.getByText('3 grup · 2 tambahan')).toBeInTheDocument();
    const extras = screen.getByRole('list', { name: 'Daftar tambahan' });
    expect(within(extras).getByText('Basreng')).toBeInTheDocument();
    expect(within(extras).getByText('Nonaktif')).toBeInTheDocument();
    // Urutan grup di halaman sama dengan pratinjau kasir (sortOrder).
    const titles = screen.getAllByRole('heading', { level: 3 }).map((h) => h.textContent);
    expect(titles.slice(0, 3)).toEqual(['Saus steak', 'Level pedas', 'Nasi']);
    const legends = within(preview()).getAllByText(/·/).map((el) => el.parentElement?.textContent);
    expect(legends).toEqual(['Saus steak · Wajib pilih 1', 'Level pedas · Pilih 1 sampai 2', 'Nasi · Opsional, maks 1']);
    // Tambahan nonaktif tidak ikut pratinjau (seperti kasir).
    expect(within(preview()).getByText('Basreng')).toBeInTheDocument();
    expect(within(preview()).queryByText('Ekstra kentang')).not.toBeInTheDocument();
    expect(writes()).toHaveLength(0);
  });

  it('menu dengan pilihan kurang dari minimal ditandai "Pilihan menu belum lengkap"', async () => {
    setup({ db: { product: makeProduct({ modifiersIncomplete: true }) } });
    expect(await screen.findByText('Pilihan menu belum lengkap')).toBeInTheDocument();
  });

  it('menu milik tenant atau outlet lain (404) menampilkan "Menu tidak ditemukan"', async () => {
    setup({ db: { product: new ApiError('NOT_FOUND', 'Produk tidak ditemukan', 404) } });
    expect(await screen.findByText('Menu tidak ditemukan')).toBeInTheDocument();
    expect(screen.queryByText('Pilihan untuk pelanggan')).not.toBeInTheDocument();
  });
});

describe('Detail menu: paket dan hak akses', () => {
  it('Basic menampilkan ajakan upgrade tanpa bagian pilihan dan tanpa memuat data menu', async () => {
    setup({ mod: false });
    expect(await screen.findByText(/tersedia di paket yang lebih tinggi/)).toBeInTheDocument();
    expect(screen.queryByText('Pilihan untuk pelanggan')).not.toBeInTheDocument();
    expect(apiFetch).not.toHaveBeenCalledWith('/products/p1');
    expect(apiFetchResult).not.toHaveBeenCalled();
  });

  it('peran tanpa manage_products (kasir, dapur) terkunci dan tidak memanggil API menu', async () => {
    setup({ permissions: ['create_order'] });
    expect(await screen.findByText('Halaman ini hanya untuk pemilik atau manajer')).toBeInTheDocument();
    expect(apiFetch).not.toHaveBeenCalledWith('/products/p1');
    expect(apiFetchResult).not.toHaveBeenCalled();
  });
});

describe('Detail menu: buat grup baru', () => {
  it('dua aturan, pratinjau ikut berubah, satu POST, kartu grup muncul, formulir tertutup', async () => {
    const { user, state } = setup();
    await user.click(await screen.findByRole('button', { name: '+ Tambah grup pilihan' }));
    expect(screen.queryByRole('button', { name: '+ Tambah grup pilihan' })).not.toBeInTheDocument();

    const form = screen.getByRole('region', { name: 'Grup pilihan baru' });
    await user.type(within(form).getByLabelText(/^Nama grup/), 'Topping');
    await user.click(within(form).getByRole('radio', { name: 'Boleh pilih beberapa' }));
    const min = within(form).getByLabelText('Paling sedikit');
    const max = within(form).getByLabelText('Paling banyak');
    await user.clear(min);
    await user.type(min, '1');
    await user.clear(max);
    await user.type(max, '2');
    await user.type(within(form).getByLabelText('Nama pilihan 1'), 'Keju leleh');
    await user.click(within(form).getByRole('button', { name: '+ Tambah pilihan' }));
    await user.type(within(form).getByLabelText('Nama pilihan 2'), 'Telur');
    const price2 = within(form).getByLabelText('Harga pilihan 2');
    await user.clear(price2);
    await user.type(price2, '2.000');
    await user.click(within(form).getByRole('button', { name: '+ Tambah pilihan' }));
    await user.type(within(form).getByLabelText('Nama pilihan 3'), 'Jamur');
    // Pilihan ke-3 dinaikkan: urutan kiriman mengikuti isian.
    await user.click(within(form).getByRole('button', { name: 'Naikkan pilihan 3' }));
    expect(within(form).getByText('Di kasir tertulis: "Topping · Pilih 1 sampai 2"')).toBeInTheDocument();

    const draft = within(preview()).getByText('Baru').closest('fieldset') as HTMLElement;
    expect(within(draft).getByText('Topping')).toBeInTheDocument();
    expect(within(draft).getByText('+Rp2.000')).toBeInTheDocument();

    apiFetch.mockImplementationOnce((path: string) => {
      const topping = grp('g9', 'Topping', 1, 2, [member('t1', 'Keju leleh', 0, 0), member('t2', 'Jamur', 0, 1), member('t3', 'Telur', 2000, 2)], 5);
      state.groups = [...state.groups, topping];
      state.product = makeProduct({ modifiers: [...makeProduct().modifiers, ...linkedOf(topping)] });
      return Promise.resolve({ path });
    });
    await user.click(within(form).getByRole('button', { name: 'Simpan grup' }));

    await waitFor(() => expect(screen.queryByRole('region', { name: 'Grup pilihan baru' })).not.toBeInTheDocument());
    expect(writes()).toEqual([
      [
        '/products/p1/modifier-groups',
        {
          method: 'POST',
          body: {
            name: 'Topping',
            minSelect: 1,
            maxSelect: 2,
            options: [
              { name: 'Keju leleh', price: 0 },
              { name: 'Jamur', price: 0 },
              { name: 'Telur', price: 2000 },
            ],
          },
        },
      ],
    ]);
    const saved = await screen.findByRole('listitem', { name: 'Grup Topping' });
    expect(within(saved).getByText('Pilih 1 sampai 2')).toBeInTheDocument();
    expect(within(within(saved).getByRole('list')).getAllByRole('listitem').map((li) => li.textContent)).toEqual([
      expect.stringContaining('Keju leleh'),
      expect.stringContaining('Jamur'),
      expect.stringContaining('Telur'),
    ]);
    expect(screen.getByRole('button', { name: '+ Tambah grup pilihan' })).toBeInTheDocument();
  });

  it('"Wajib pilih satu" menyimpan min 1 maks 1; Paling sedikit 0 tampil "Opsional, maks N"', async () => {
    const { user } = setup();
    await user.click(await screen.findByRole('button', { name: '+ Tambah grup pilihan' }));
    const form = screen.getByRole('region', { name: 'Grup pilihan baru' });
    await user.type(within(form).getByLabelText(/^Nama grup/), 'Minum');
    await user.click(within(form).getByRole('radio', { name: 'Boleh pilih beberapa' }));
    const max = within(form).getByLabelText('Paling banyak');
    await user.clear(max);
    await user.type(max, '3');
    expect(within(form).getByText('Di kasir tertulis: "Minum · Opsional, maks 3"')).toBeInTheDocument();
    await user.click(within(form).getByRole('radio', { name: /^Wajib pilih satu/ }));
    await user.type(within(form).getByLabelText('Nama pilihan 1'), 'Es teh');
    await user.click(within(form).getByRole('button', { name: 'Simpan grup' }));
    await waitFor(() =>
      expect(apiFetch).toHaveBeenCalledWith('/products/p1/modifier-groups', {
        method: 'POST',
        body: { name: 'Minum', minSelect: 1, maxSelect: 1, options: [{ name: 'Es teh', price: 0 }] },
      }),
    );
  });

  it('isian salah ditolak di klien tanpa permintaan; pesan di isian terkait; isian tidak hilang', async () => {
    const { user } = setup();
    await user.click(await screen.findByRole('button', { name: '+ Tambah grup pilihan' }));
    const form = screen.getByRole('region', { name: 'Grup pilihan baru' });
    const save = within(form).getByRole('button', { name: 'Simpan grup' });

    // Nama grup kosong dan nama pilihan kosong.
    await user.click(save);
    expect(within(form).getByText('Nama grup wajib diisi')).toBeInTheDocument();
    expect(within(form).getByText('Nama pilihan wajib diisi')).toBeInTheDocument();

    await user.type(within(form).getByLabelText(/^Nama grup/), 'Level');
    await user.type(within(form).getByLabelText('Nama pilihan 1'), 'SP');
    await user.click(within(form).getByRole('radio', { name: 'Boleh pilih beberapa' }));
    const min = within(form).getByLabelText('Paling sedikit');
    const max = within(form).getByLabelText('Paling banyak');

    for (const [minText, maxText, message] of [
      ['2', '1', 'Minimal tidak boleh lebih besar dari maksimal'],
      ['0', '0', 'Paling banyak harus angka bulat 1 sampai 20.'],
      ['0', '21', 'Paling banyak harus angka bulat 1 sampai 20.'],
      ['2', '2', 'Minimal pilih 2, tetapi pilihan hanya 1'],
    ] as const) {
      await user.clear(min);
      await user.type(min, minText);
      await user.clear(max);
      await user.type(max, maxText);
      await user.click(save);
      expect(within(form).getByText(message)).toBeInTheDocument();
    }
    await user.clear(min);
    await user.type(min, '0');
    await user.clear(max);
    await user.type(max, '1');

    const price = within(form).getByLabelText('Harga pilihan 1');
    for (const bad of ['12.5', '-1', '12,5']) {
      await user.clear(price);
      await user.type(price, bad);
      await user.click(save);
      expect(within(form).getByText(/Harga harus Rupiah bulat/)).toBeInTheDocument();
    }
    await user.clear(price);
    await user.type(price, '0');

    // Nama kembar dalam daftar.
    await user.click(within(form).getByRole('button', { name: '+ Tambah pilihan' }));
    await user.type(within(form).getByLabelText('Nama pilihan 2'), 'sp');
    await user.click(save);
    expect(within(form).getByText('Nama tambahan sudah dipakai.')).toBeInTheDocument();

    // Tidak ada pilihan.
    await user.click(within(form).getByRole('button', { name: 'Hapus pilihan 2' }));
    await user.click(within(form).getByRole('button', { name: 'Hapus pilihan 1' }));
    await user.click(save);
    expect(within(form).getByText('Isi minimal 1 pilihan')).toBeInTheDocument();
    expect(writes()).toHaveLength(0);
    expect(within(form).getByLabelText(/^Nama grup/)).toHaveValue('Level');
  });

  it('server menolak (nama grup sudah dipakai atau internet putus): pesan tampil dan isian tetap', async () => {
    const { user } = setup();
    await user.click(await screen.findByRole('button', { name: '+ Tambah grup pilihan' }));
    const form = screen.getByRole('region', { name: 'Grup pilihan baru' });
    await user.type(within(form).getByLabelText(/^Nama grup/), 'Saus steak');
    await user.type(within(form).getByLabelText('Nama pilihan 1'), 'Saus Keju');
    apiFetch.mockRejectedValueOnce(new ApiError('BAD_REQUEST', 'Nama grup sudah dipakai', 409));
    await user.click(within(form).getByRole('button', { name: 'Simpan grup' }));
    expect(await within(form).findByText('Nama grup sudah dipakai')).toBeInTheDocument();
    apiFetch.mockRejectedValueOnce(new ApiError('NETWORK_ERROR', 'Tidak dapat terhubung ke server.', 0));
    await user.click(within(form).getByRole('button', { name: 'Simpan grup' }));
    expect(await within(form).findByRole('alert')).toHaveTextContent('Tidak dapat terhubung ke server.');
    expect(within(form).getByLabelText(/^Nama grup/)).toHaveValue('Saus steak');
    expect(within(form).getByLabelText('Nama pilihan 1')).toHaveValue('Saus Keju');
  });

  it('Batal tidak menyimpan apa pun dan mengosongkan isian', async () => {
    const { user } = setup();
    await user.click(await screen.findByRole('button', { name: '+ Tambah grup pilihan' }));
    await user.type(screen.getByLabelText(/^Nama grup/), 'X');
    await user.click(within(screen.getByRole('region', { name: 'Grup pilihan baru' })).getByRole('button', { name: 'Batal' }));
    await user.click(screen.getByRole('button', { name: '+ Tambah grup pilihan' }));
    expect(screen.getByLabelText(/^Nama grup/)).toHaveValue('');
    expect(writes()).toHaveLength(0);
  });
});

describe('Detail menu: pakai grup dan tambahan yang sudah ada', () => {
  it('grup yang sudah dipakai menu ini redup; memilih grup lain tampil "Baru" di pratinjau lalu satu POST pasang', async () => {
    const { user } = setup();
    await user.click(await screen.findByRole('button', { name: '+ Tambah grup pilihan' }));
    await user.click(screen.getByRole('tab', { name: 'Pakai grup yang sudah ada' }));
    expect(screen.getByRole('radio', { name: 'Saus steak' })).toBeDisabled();
    expect(screen.getByRole('radio', { name: 'Kosong' })).toBeDisabled();
    expect(screen.getByText(/Sambal Ijo · dipakai di Steak Crispy/)).toBeInTheDocument();
    await user.type(screen.getByLabelText('Cari grup'), 'samb');
    expect(screen.queryByRole('radio', { name: 'Nasi' })).not.toBeInTheDocument();
    await user.click(screen.getByRole('radio', { name: 'Sambal' }));
    const draft = within(preview()).getByText('Baru').closest('fieldset') as HTMLElement;
    expect(within(draft).getByText('Sambal Ijo')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Pakai di menu ini' }));
    await waitFor(() => expect(writes()).toEqual([['/products/p1/modifier-groups/g4', { method: 'POST' }]]));
  });

  it('grup kosong bisa dihapus dari daftar grup; penolakan server tampil', async () => {
    const { user } = setup();
    await user.click(await screen.findByRole('button', { name: '+ Tambah grup pilihan' }));
    await user.click(screen.getByRole('tab', { name: 'Pakai grup yang sudah ada' }));
    expect(screen.queryByRole('button', { name: 'Hapus grup Sambal' })).not.toBeInTheDocument();
    apiFetch.mockRejectedValueOnce(new Error('Pindahkan pilihan dulu'));
    await user.click(screen.getByRole('button', { name: 'Hapus grup Kosong' }));
    expect(await screen.findByText('Pindahkan pilihan dulu')).toBeInTheDocument();
    expect(apiFetch).toHaveBeenCalledWith('/modifier-groups/g5', { method: 'DELETE' });
  });

  it('pakai tambahan yang sudah ada: hanya tambahan aktif tanpa grup yang belum terpasang, satu POST menambah', async () => {
    const { user } = setup();
    await user.click(await screen.findByRole('button', { name: 'Pakai tambahan yang sudah ada' }));
    const panel = screen.getByRole('region', { name: 'Pakai tambahan yang sudah ada' });
    await user.click(await within(panel).findByRole('checkbox', { name: /Keju/ }));
    expect(within(panel).getAllByRole('checkbox')).toHaveLength(1);
    await user.click(within(panel).getByRole('button', { name: 'Pasang ke menu ini' }));
    await waitFor(() =>
      expect(writes()).toEqual([['/products/p1/modifiers', { method: 'POST', body: { modifierIds: ['e3'] } }]]),
    );
  });
});

describe('Detail menu: pilihan di dalam grup', () => {
  it('tambah pilihan ke grup: pratinjau "+Rp5.000", POST dengan groupId; gagal simpan membiarkan baris dan isian', async () => {
    const { user } = setup();
    await user.click(await screen.findByRole('button', { name: '+ Tambah pilihan ke Nasi' }));
    const row = screen.getByRole('form', { name: 'Tambah pilihan ke Nasi' });
    await user.type(within(row).getByLabelText('Nama pilihan'), 'Nasi Jumbo');
    const price = within(row).getByLabelText(/^Harga/);
    await user.clear(price);
    await user.type(price, '5.000');
    const nasiPreview = within(preview()).getByText('Baru').closest('fieldset') as HTMLElement;
    expect(within(nasiPreview).getByText('Nasi Jumbo').closest('label')).toHaveTextContent('+Rp5.000');

    apiFetch.mockRejectedValueOnce(new ApiError('NETWORK_ERROR', 'Tidak dapat terhubung ke server.', 0));
    await user.click(within(row).getByRole('button', { name: 'Simpan' }));
    expect(await within(row).findByRole('alert')).toHaveTextContent('Tidak dapat terhubung ke server.');
    expect(within(row).getByLabelText('Nama pilihan')).toHaveValue('Nasi Jumbo');
    expect(apiFetch).toHaveBeenCalledWith('/products/p1/modifier-options', {
      method: 'POST',
      body: { name: 'Nasi Jumbo', price: 5000, groupId: 'g2' },
    });

    await user.click(within(row).getByRole('button', { name: 'Simpan' }));
    await waitFor(() => expect(screen.queryByRole('form', { name: 'Tambah pilihan ke Nasi' })).not.toBeInTheDocument());
  });

  it('tambahan baru "12.500" mengirim 12500 tanpa grup; harga salah ditolak tanpa permintaan', async () => {
    const { user } = setup();
    await user.click(await screen.findByRole('button', { name: '+ Tambah tambahan' }));
    const row = screen.getByRole('form', { name: 'Tambahan baru' });
    await user.type(within(row).getByLabelText('Nama pilihan'), 'Extra');
    const price = within(row).getByLabelText(/^Harga/);
    for (const bad of ['12.5', '-1', '12,5']) {
      await user.clear(price);
      await user.type(price, bad);
      await user.click(within(row).getByRole('button', { name: 'Simpan' }));
      expect(within(row).getByText(/Harga harus Rupiah bulat/)).toBeInTheDocument();
    }
    expect(writes()).toHaveLength(0);
    await user.clear(price);
    await user.type(price, '12.500');
    await user.click(within(row).getByRole('button', { name: 'Simpan' }));
    await waitFor(() =>
      expect(writes()).toEqual([['/products/p1/modifier-options', { method: 'POST', body: { name: 'Extra', price: 12500 } }]]),
    );
  });

  it('ubah nama dan harga memakai PATCH tanpa effects; error server tampil dan isian tetap; Batal tidak menyimpan', async () => {
    const { user } = setup();
    await user.click(await screen.findByRole('button', { name: 'Ubah Basreng' }));
    const row = screen.getByRole('form', { name: 'Ubah Basreng' });
    apiFetch.mockRejectedValueOnce(new Error('Nama tambahan sudah dipakai.'));
    const name = within(row).getByLabelText('Nama pilihan');
    await user.clear(name);
    await user.type(name, 'Basreng pedas');
    const price = within(row).getByLabelText(/^Harga/);
    await user.clear(price);
    await user.type(price, '7.000');
    await user.click(within(row).getByRole('button', { name: 'Simpan' }));
    expect(await within(row).findByText('Nama tambahan sudah dipakai.')).toBeInTheDocument();
    expect(within(row).getByLabelText('Nama pilihan')).toHaveValue('Basreng pedas');
    expect(apiFetch).toHaveBeenCalledWith('/modifiers/e1', { method: 'PATCH', body: { name: 'Basreng pedas', price: 7000 } });

    await user.click(within(row).getByRole('button', { name: 'Batal' }));
    expect(screen.queryByRole('form', { name: 'Ubah Basreng' })).not.toBeInTheDocument();
    expect(writes()).toHaveLength(1);
  });

  it('nonaktifkan memakai DELETE dan aktifkan lagi memakai PATCH isActive true', async () => {
    const { user } = setup();
    await user.click(await screen.findByRole('button', { name: 'Ubah Basreng' }));
    await user.click(screen.getByRole('button', { name: 'Nonaktifkan' }));
    await waitFor(() => expect(apiFetch).toHaveBeenCalledWith('/modifiers/e1', { method: 'DELETE' }));
    await user.click(await screen.findByRole('button', { name: 'Ubah Ekstra kentang' }));
    await user.click(screen.getByRole('button', { name: 'Aktifkan lagi' }));
    await waitFor(() =>
      expect(apiFetch).toHaveBeenCalledWith('/modifiers/e2', { method: 'PATCH', body: { isActive: true } }),
    );
  });
});

describe('Detail menu: urutan dan menu grup', () => {
  it('menaikkan pilihan menyimpan seluruh isi grup dengan urutan baru', async () => {
    const { user } = setup();
    await user.click(await screen.findByRole('button', { name: 'Naikkan P' }));
    await waitFor(() =>
      expect(apiFetch).toHaveBeenCalledWith('/modifier-groups/g3/modifiers', {
        method: 'PUT',
        body: { modifierIds: ['l1', 'l3', 'l2'] },
      }),
    );
    expect(screen.getByRole('button', { name: 'Naikkan SP' })).toBeDisabled();
  });

  it('menurunkan grup menyimpan sortOrder grup yang berubah saja', async () => {
    const { user } = setup();
    expect(await screen.findByRole('button', { name: 'Naikkan grup Saus steak' })).toBeDisabled();
    await user.click(screen.getByRole('button', { name: 'Turunkan grup Saus steak' }));
    await waitFor(() => expect(writes()).toHaveLength(2));
    expect(writes()).toEqual(
      expect.arrayContaining([
        ['/modifier-groups/g3', { method: 'PATCH', body: { sortOrder: 0 } }],
        ['/modifier-groups/g1', { method: 'PATCH', body: { sortOrder: 1 } }],
      ]),
    );
  });

  it('menu "..." : Lepas dari menu ini mengirim daftar tanpa grup itu; Nonaktifkan grup; Hapus grup hanya untuk grup kosong', async () => {
    const { user } = setup();
    await user.click(await screen.findByRole('button', { name: 'Menu grup Nasi' }));
    const menu = screen.getByRole('menu', { name: 'Menu grup Nasi' });
    expect(within(menu).queryByRole('menuitem', { name: 'Hapus grup' })).not.toBeInTheDocument();
    await user.click(within(menu).getByRole('menuitem', { name: 'Lepas dari menu ini' }));
    await waitFor(() =>
      expect(apiFetch).toHaveBeenCalledWith('/products/p1/modifiers', {
        method: 'PUT',
        body: { modifierIds: ['s1', 's2', 's3', 'l1', 'l2', 'l3', 'e1', 'e2'] },
      }),
    );
    await user.click(screen.getByRole('button', { name: 'Menu grup Saus steak' }));
    await user.click(screen.getByRole('menuitem', { name: 'Nonaktifkan grup' }));
    await waitFor(() =>
      expect(apiFetch).toHaveBeenCalledWith('/modifier-groups/g1', { method: 'PATCH', body: { isActive: false } }),
    );
  });

  it('Ubah aturan menampilkan "Dipakai juga di" sebelum disimpan lalu PATCH aturan grup', async () => {
    const { user } = setup();
    await user.click(await screen.findByRole('button', { name: 'Ubah aturan Saus steak' }));
    const form = screen.getByRole('form', { name: 'Ubah aturan Saus steak' });
    expect(within(form).getByRole('note')).toHaveTextContent('Dipakai juga di Steak Crispy');
    await user.click(within(form).getByRole('radio', { name: 'Boleh pilih beberapa' }));
    const max = within(form).getByLabelText('Paling banyak');
    await user.clear(max);
    await user.type(max, '2');
    expect(within(preview()).getByText('Saus steak')).toHaveTextContent('Saus steak · Pilih 1 sampai 2');
    await user.click(within(form).getByRole('button', { name: 'Simpan aturan' }));
    await waitFor(() =>
      expect(apiFetch).toHaveBeenCalledWith('/modifier-groups/g1', {
        method: 'PATCH',
        body: { name: 'Saus steak', minSelect: 1, maxSelect: 2 },
      }),
    );
  });
});
