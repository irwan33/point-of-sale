import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { ToastProvider } from '@pos/ui';

import { ApiError } from '@/lib/api';

const apiFetch = vi.hoisted(() => vi.fn());

vi.mock('@/lib/api', async () => {
  const original = (await vi.importActual('@/lib/api')) as Record<string, unknown>;
  return { ...original, apiFetch: (...args: unknown[]) => apiFetch(...args) };
});

import {
  CSV_HEADERS,
  exportRowsToCsv,
  issueText,
  ProductCsvCard,
  readImportFile,
  TEMPLATE_CSV,
  type ProductExportRow,
  type ProductImportResponse,
} from './product-csv-card';

const HEADER = CSV_HEADERS.join(';');

function readOk(text: string) {
  const result = readImportFile(text);
  if (!result.ok) throw new Error(result.error);
  return result;
}

describe('readImportFile', () => {
  it('header huruf campuran dan spasi, tab, satu menu 3 bahan + menu tanpa resep, baris CONTOH dilewati', () => {
    const header = ['  NAMA   MENU', 'kategori', 'Harga Jual', 'nama bahan', 'JUMLAH', 'satuan', 'Harga bahan per satuan', 'Tampil di', 'Status', 'Catatan'].join('\t');
    const text = [
      header,
      'CONTOH Es Kopi\tMinuman\t18000\tKopi\t15\tg\t180\t\t\t',
      'Es Kopi\tMinuman\tRp 20.000\tKopi\t0,5\tg\t180\tKasir|QR\tAktif\t',
      'Es Kopi\t\t\tSusu\t120\tML\t18,5\t\t\t',
      'Es Kopi\t\t\tGula\t1,1250\tml\t0\t\t\t',
      'Air\tMinuman\t5000\t\t\t\t\tKasir|qr|WEB|POS\tNonaktif\t',
    ].join('\n');
    const result = readOk(text);
    expect(result.skippedExamples).toBe(1);
    expect(result.rowErrors).toEqual([]);
    expect(result.notes).toEqual(['Berkas memakai tab, sudah kami baca otomatis.', 'Kolom "Catatan" tidak dikenal dan diabaikan.']);
    expect(result.rows.map((row) => row.row)).toEqual([3, 4, 5, 6]);
    expect(result.rows[0]).toEqual({
      row: 3,
      menuName: 'Es Kopi',
      category: 'Minuman',
      price: 20000,
      description: null,
      channels: ['POS', 'QR'],
      status: 'ACTIVE',
      ingredientName: 'Kopi',
      quantity: 0.5,
      unit: 'g',
      ingredientCost: 180,
    });
    expect(result.rows[1]).toMatchObject({ category: null, price: null, unit: 'ml', ingredientCost: 18.5, channels: null, status: null });
    expect(result.rows[2]).toMatchObject({ quantity: 1.125, ingredientCost: 0 });
    expect(result.rows[3]).toMatchObject({ ingredientName: null, quantity: null, unit: null, channels: ['POS', 'QR', 'WEB'], status: 'INACTIVE' });
  });

  it('galat baca per baris masuk rowErrors, bukan rows', () => {
    const result = readOk(`${HEADER}\nEs Teh;Minuman;12500,5;Teh;1.125;kg;;;Ojol;Mati\nKopi;Minuman;10000;;;;;;;`);
    expect(result.rows.map((row) => row.menuName)).toEqual(['Kopi']);
    expect(result.rowErrors).toHaveLength(1);
    expect(result.rowErrors[0]).toMatchObject({ row: 2, menuName: 'Es Teh' });
    for (const part of ['Harga jual:', 'Jumlah:', 'Satuan:', 'Tampil di:', 'Status:']) {
      expect(result.rowErrors[0]?.message).toContain(part);
    }
  });

  it('teks melewati batas panjang server jadi galat baris, bukan menolak seluruh berkas', () => {
    const long = 'x'.repeat(250);
    const result = readOk(`${HEADER}\n${long};${'k'.repeat(81)};10000;${'b'.repeat(81)};1;g;1;${'d'.repeat(201)};;`);
    expect(result.rows).toEqual([]);
    expect(result.rowErrors[0]?.menuName).toHaveLength(200);
    for (const part of ['Nama menu lebih dari 80', 'Kategori lebih dari 80', 'Nama bahan lebih dari 80', 'Deskripsi lebih dari 200']) {
      expect(result.rowErrors[0]?.message).toContain(part);
    }
  });

  it.each([
    ['product_name,description,category,price\nA,,B,1', 'Berkas memakai format lama. Unduh template baru.'],
    ['', 'Berkas ini kosong'],
    ['Nama menu;Kategori;Harga jual\nA;B;1', 'Kolom Nama bahan, Jumlah, Satuan, Harga bahan per satuan tidak ada'],
    [`${HEADER};nama menu\nA;B;1;;;;;;;;`, 'Kolom "nama menu" muncul dua kali'],
    [HEADER, 'Berkas ini belum berisi menu. Isi baris di bawah contoh.'],
  ])('galat berkas %#', (text, message) => {
    const result = readImportFile(text);
    expect(result.ok).toBe(false);
    expect(!result.ok && result.error).toContain(message);
  });

  it('lebih dari 500 baris data ditolak; 500 masih boleh', () => {
    const lines = (count: number) => [HEADER, ...Array.from({ length: count }, (_, i) => `Menu ${i};Makanan;10000;;;;;;;`)].join('\n');
    expect(readImportFile(lines(500)).ok).toBe(true);
    const result = readImportFile(lines(501));
    expect(!result.ok && result.error).toContain('lebih dari 500 baris');
  });
});

describe('ekspor dan template', () => {
  const base: ProductExportRow = {
    menuName: 'Kopi',
    category: 'Minuman',
    price: 18000,
    description: null,
    channels: ['POS', 'QR', 'WEB'],
    isActive: true,
    ingredientName: null,
    quantity: null,
    unit: null,
    ingredientCost: null,
  };

  it('bolak-balik ekspor lalu baca: angka dan nama berawalan rumus kembali persis', () => {
    const quantities = [0.5, 0.125, 1.125, 1000.123, 12.3456];
    const costs = [18.5, 0.0001, 1250000];
    const names = ['=SUM(A1)', '+62 Kopi', '-Diskon', '@Teh', "'Kutip"];
    const rows: ProductExportRow[] = [
      ...quantities.map((quantity, i) => ({ ...base, ingredientName: `Bahan ${i}`, quantity, unit: 'g' as const, ingredientCost: costs[i % 3]! })),
      ...names.map((name) => ({ ...base, menuName: name, category: name, description: name, ingredientName: name, quantity: 1, unit: 'pcs' as const, ingredientCost: 0, channels: ['QR' as const], isActive: false })),
    ];
    const csv = exportRowsToCsv(rows);
    expect(csv.startsWith(`\uFEFF${HEADER}\r\n`)).toBe(true);
    expect(csv).toContain(";'=SUM(A1);");

    const read = readOk(csv);
    expect(read.notes).toEqual(['Berkas memakai titik koma, sudah kami baca otomatis.']);
    expect(read.rowErrors).toEqual([]);
    expect(read.rows.slice(0, 5).map((row) => row.quantity)).toEqual(quantities);
    expect(read.rows.slice(0, 5).map((row) => row.ingredientCost)).toEqual([18.5, 0.0001, 1250000, 18.5, 0.0001]);
    expect(read.rows[0]).toMatchObject({ price: 18000, channels: ['POS', 'QR', 'WEB'], status: 'ACTIVE' });
    for (const [i, name] of names.entries()) {
      expect(read.rows[5 + i]).toMatchObject({ menuName: name, category: name, description: name, ingredientName: name, channels: ['QR'], status: 'INACTIVE' });
    }
  });

  it('template: header + baris CONTOH saja, diimpor tanpa diubah = belum berisi menu', () => {
    expect(TEMPLATE_CSV.startsWith(`\uFEFF${HEADER}\r\n`)).toBe(true);
    expect(TEMPLATE_CSV.trim().split('\r\n').slice(1).every((line) => line.startsWith('CONTOH'))).toBe(true);
    expect(readImportFile(TEMPLATE_CSV)).toEqual({ ok: false, error: 'Berkas ini belum berisi menu. Isi baris di bawah contoh.' });
  });
});

function response(overrides: Partial<ProductImportResponse> = {}): ProductImportResponse {
  return {
    summary: { newMenus: 1, updatedMenus: 0, unchangedMenus: 0, skippedMenus: 1, newIngredients: 2, ingredientPriceChanges: 0, hppAffectedMenus: 0 },
    menus: [
      { name: 'Kopi', action: 'NEW', rows: [2] },
      { name: 'Teh', action: 'SKIPPED', rows: [3] },
    ],
    issues: Array.from({ length: 30 }, (_, i) => ({ row: i + 2, menuName: 'Teh', level: 'ERROR' as const, message: `Masalah nomor ${i + 1}.` })),
    ingredientChanges: [],
    ...overrides,
  };
}

const FILE_TEXT = `${HEADER}\nKopi;Minuman;10000;Gula;10;g;20;;;\nTeh;Minuman;8000;;;;;;;`;

function renderCard() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const invalidate = vi.spyOn(client, 'invalidateQueries');
  const view = render(
    <QueryClientProvider client={client}>
      <ToastProvider>
        <ProductCsvCard />
      </ToastProvider>
    </QueryClientProvider>,
  );
  return { ...view, invalidate };
}

function pick(container: HTMLElement, text = FILE_TEXT) {
  const file = new File([text], 'menu.csv', { type: 'text/csv' });
  Object.defineProperty(file, 'text', { value: () => Promise.resolve(text) }); // jsdom belum punya File.text
  fireEvent.change(container.querySelector('input[type=file]')!, { target: { files: [file] } });
}

describe('ProductCsvCard', () => {
  let blobs: Blob[];
  beforeEach(() => {
    blobs = [];
    URL.createObjectURL = vi.fn((blob: Blob) => {
      blobs.push(blob);
      return 'blob:x';
    });
    URL.revokeObjectURL = vi.fn();
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});
  });
  afterEach(() => {
    cleanup();
    apiFetch.mockReset();
  });

  it('tombol berurutan: Unduh template, Pilih berkas, Ekspor menu', () => {
    renderCard();
    const labels = screen.getAllByRole('button').map((button) => button.textContent);
    expect(labels).toEqual(['Unduh template', 'Pilih berkas', 'Ekspor menu']);
  });

  it('pilih berkas -> Periksa dulu dengan 30 masalah lengkap; kotak harga memanggil preview lagi; simpan yang benar saja sekali', async () => {
    let resolveImport: (value: ProductImportResponse) => void = () => {};
    apiFetch.mockImplementation((path: string) => {
      if (path === '/products/import/preview') return Promise.resolve(response());
      if (path === '/products/import') return new Promise((resolve) => (resolveImport = resolve));
      return Promise.reject(new Error(`tak terduga ${path}`));
    });
    const { container, invalidate } = renderCard();
    pick(container);

    expect(await screen.findByText('Periksa dulu')).toBeInTheDocument();
    expect(screen.getByText(/1 menu baru, 0 menu diubah, 0 menu tidak berubah, 2 bahan baru/)).toBeInTheDocument();
    expect(within(screen.getByRole('list', { name: 'Daftar masalah' })).getAllByRole('listitem')).toHaveLength(30);
    expect(screen.getByText(/Baris 31, Teh: Masalah nomor 30\./)).toBeInTheDocument();
    expect(screen.getByText('1 menu dilewati karena ada baris yang salah.')).toBeInTheDocument();

    const firstBody = apiFetch.mock.calls[0]?.[1]?.body;
    expect(apiFetch.mock.calls[0]?.[1]?.method).toBe('POST');
    expect(firstBody.updateIngredientPrices).toBe(false);
    expect(firstBody.rows).toHaveLength(2);
    expect(firstBody.rows[0]).toMatchObject({ row: 2, menuName: 'Kopi', price: 10000, ingredientName: 'Gula', quantity: 10, unit: 'g', ingredientCost: 20 });

    fireEvent.click(screen.getByLabelText('Perbarui harga bahan yang sudah ada'));
    await waitFor(() => expect(apiFetch).toHaveBeenCalledTimes(2));
    expect(apiFetch.mock.calls[1]?.[1]?.body.updateIngredientPrices).toBe(true);

    const save = await screen.findByRole('button', { name: 'Simpan yang benar saja (1 menu)' });
    fireEvent.click(save);
    fireEvent.click(save);
    await waitFor(() => expect(screen.getByRole('button', { name: 'Menyimpan...' })).toBeDisabled());
    expect(apiFetch.mock.calls.filter(([path]) => path === '/products/import')).toHaveLength(1);
    expect(apiFetch.mock.calls[2]?.[1]?.body.updateIngredientPrices).toBe(true);

    resolveImport(
      response({
        issues: [{ row: 3, menuName: 'Teh', level: 'ERROR', message: 'Kategori kosong.' }],
        saved: { menus: 1, ingredients: 2, failed: [] },
      }),
    );
    expect(await screen.findByText('Hasil impor')).toBeInTheDocument();
    expect(screen.getByText(/1 menu baru, 0 diubah, 2 bahan baru dibuat\. 1 gagal\./)).toBeInTheDocument();
    expect(screen.getByText('2 bahan baru berstok 0. Isi stok di Inventory.')).toBeInTheDocument();
    expect(screen.getByText(/Baris 3, Teh: Kategori kosong\./)).toBeInTheDocument();
    expect(invalidate.mock.calls.map(([filters]) => filters?.queryKey?.[0])).toEqual(['products', 'categories', 'ingredients', 'dashboard']);

    fireEvent.click(screen.getByRole('button', { name: 'Unduh baris tidak disimpan (CSV)' }));
    expect(blobs).toHaveLength(1);
  });

  it('tanpa galat tombol berbunyi "Simpan"; internet putus saat simpan tidak mengulang', async () => {
    apiFetch.mockImplementation((path: string) =>
      path === '/products/import/preview'
        ? Promise.resolve(response({ issues: [], summary: { ...response().summary, skippedMenus: 0 }, menus: [{ name: 'Kopi', action: 'NEW', rows: [2] }] }))
        : Promise.reject(new ApiError('NETWORK_ERROR', 'x', 0)),
    );
    const { container } = renderCard();
    pick(container);
    fireEvent.click(await screen.findByRole('button', { name: 'Simpan' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Internet putus. Kami belum tahu apakah sebagian sudah tersimpan');
    expect(apiFetch).toHaveBeenCalledTimes(2);
    expect(screen.queryByText('Periksa dulu')).not.toBeInTheDocument();
  });

  it('galat berkas tidak memanggil server; internet putus saat periksa', async () => {
    const { container } = renderCard();
    pick(container, 'product_name,category,price\nA,B,1');
    expect(await screen.findByRole('alert')).toHaveTextContent('Berkas memakai format lama. Unduh template baru.');
    expect(apiFetch).not.toHaveBeenCalled();

    apiFetch.mockRejectedValue(new ApiError('NETWORK_ERROR', 'x', 0));
    pick(container);
    await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent('Internet putus. Belum ada yang tersimpan. Coba lagi.'));
  });

  it('Ekspor menu mengunduh CSV titik koma dari GET /products/export', async () => {
    apiFetch.mockResolvedValue({
      rows: [{ menuName: '=Kopi', category: 'Minuman', price: 18000, description: null, channels: ['POS', 'WEB'], isActive: false, ingredientName: 'Gula', quantity: 1.125, unit: 'g', ingredientCost: 18.5 }],
    });
    renderCard();
    fireEvent.click(screen.getByRole('button', { name: 'Ekspor menu' }));
    await waitFor(() => expect(blobs).toHaveLength(1));
    expect(apiFetch).toHaveBeenCalledWith('/products/export');
    const text = await new Promise<string>((resolve) => {
      const reader = new FileReader();
      reader.onload = () => resolve(reader.result as string);
      reader.readAsText(blobs[0]!);
    });
    expect(text).toContain("'=Kopi;Minuman;18000;Gula;1,1250;g;18,5;;Kasir|Web;Nonaktif\r\n");
  });
});

describe('issueText', () => {
  it('menulis awalan "Baris N, menu:" sekali, baik pesan server (sudah berawalan) maupun pesan peramban', () => {
    expect(issueText({ row: 2, menuName: 'Kopi', message: 'Baris 2, Kopi: Stok akan diganti: 87 menjadi 80.' })).toBe(
      'Baris 2, Kopi: Stok akan diganti: 87 menjadi 80.',
    );
    expect(issueText({ row: 5, menuName: '', message: 'Harga jual: Harga harus Rupiah bulat lebih dari 0.' })).toBe(
      'Baris 5, (tanpa nama): Harga jual: Harga harus Rupiah bulat lebih dari 0.',
    );
  });
});
