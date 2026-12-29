import { PRODUCT_IMPORT_EXPERT_FILE_IN_BASIC, type ProductBasicExportRow, type ProductImportBasicResult } from '@pos/shared';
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

import { BASIC_CSV_HEADERS, BASIC_TEMPLATE_CSV, basicExportRowsToCsv, ProductCsvBasicCard, readBasicImportFile } from './product-csv-basic-card';
import { CSV_HEADERS, readImportFile } from './product-csv-card';

const HEADER = BASIC_CSV_HEADERS.join(';');

function readOk(text: string) {
  const result = readBasicImportFile(text);
  if (!result.ok) throw new Error(result.error);
  return result;
}

describe('readBasicImportFile', () => {
  it('membaca 7 kolom, CONTOH dilewati, HPP/Stok kosong = null, stok minus dikirim apa adanya', () => {
    const result = readOk(
      [HEADER, 'CONTOH Es Teh;Minuman;5000;1500;50;;Aktif', 'Es Teh;Minuman;Rp 5.000;1.500;40;Teh manis;Nonaktif', 'Kerupuk;Camilan;2000;;;;', 'Bakso;Makanan;15000;0;-2;;'].join('\n'),
    );
    expect(result.skippedExamples).toBe(1);
    expect(result.rowErrors).toEqual([]);
    expect(result.rows).toEqual([
      { row: 3, menuName: 'Es Teh', category: 'Minuman', price: 5000, costPrice: 1500, stockQty: 40, description: 'Teh manis', status: 'INACTIVE' },
      { row: 4, menuName: 'Kerupuk', category: 'Camilan', price: 2000, costPrice: null, stockQty: null, description: null, status: null },
      { row: 5, menuName: 'Bakso', category: 'Makanan', price: 15000, costPrice: 0, stockQty: -2, description: null, status: null },
    ]);
  });

  it('galat baca per kolom dengan nomor baris Excel', () => {
    const result = readOk(`${HEADER}\nTeh;${'k'.repeat(41)};12500,5;25rb;12,5;;Mungkin\nKopi;Minuman;10000;;5;;`);
    expect(result.rows.map((row) => row.menuName)).toEqual(['Kopi']);
    expect(result.rowErrors[0]).toMatchObject({ row: 2, menuName: 'Teh' });
    for (const part of ['Harga jual:', 'HPP: HPP harus Rupiah bulat', 'Stok: Stok harus bilangan bulat', 'Status:', 'Kategori lebih dari 40']) {
      expect(result.rowErrors[0]?.message).toContain(part);
    }
  });

  it('berkas Expert ditolak seluruhnya dengan pesan Basic', () => {
    expect(readBasicImportFile(`${CSV_HEADERS.join(';')}\nKopi;Minuman;10000;Gula;10;g;20;;;`)).toEqual({ ok: false, error: PRODUCT_IMPORT_EXPERT_FILE_IN_BASIC });
  });

  it('berkas Basic di kartu Expert ditolak dengan pesan Expert', () => {
    const result = readImportFile(`${HEADER}\nKopi;Minuman;10000;;5;;`);
    expect(!result.ok && result.error).toBe('Berkas ini untuk paket Basic. Unduh template Expert.');
  });
});

describe('template dan ekspor Basic', () => {
  it('template: BOM, titik koma, 2 baris CONTOH (satu ber-HPP dan Stok, satu tanpa HPP), impor = belum berisi menu', () => {
    expect(BASIC_TEMPLATE_CSV.startsWith(`\uFEFF${HEADER}\r\n`)).toBe(true);
    const lines = BASIC_TEMPLATE_CSV.trim().split('\r\n').slice(1);
    expect(lines).toHaveLength(2);
    expect(lines.every((line) => line.startsWith('CONTOH'))).toBe(true);
    expect(lines[0]?.split(';').slice(3, 5)).toEqual(['1500', '50']);
    expect(lines[1]?.split(';')[3]).toBe('');
    expect(readBasicImportFile(BASIC_TEMPLATE_CSV)).toEqual({ ok: false, error: 'Berkas ini belum berisi menu. Isi baris di bawah contoh.' });
  });

  it('bolak-balik: HPP kosong tetap kosong, angka polos, stok minus, nama berawalan rumus', () => {
    const rows: ProductBasicExportRow[] = [
      { menuName: '=Kopi', category: '-Promo', price: 1250000, costPrice: null, stockQty: 1000000, description: '@x', isActive: false },
      { menuName: 'Teh', category: 'Minuman', price: 12500, costPrice: 0, stockQty: -2, description: '', isActive: true },
      { menuName: 'Roti', category: 'Makanan', price: 5000, costPrice: 1500, stockQty: 1500, description: 'a;b', isActive: true },
    ];
    const csv = basicExportRowsToCsv(rows);
    expect(csv).toContain("'=Kopi;'-Promo;1250000;;1000000;'@x;Nonaktif\r\n");
    expect(readOk(csv).rows).toEqual([
      { row: 2, menuName: '=Kopi', category: '-Promo', price: 1250000, costPrice: null, stockQty: 1000000, description: '@x', status: 'INACTIVE' },
      { row: 3, menuName: 'Teh', category: 'Minuman', price: 12500, costPrice: 0, stockQty: -2, description: null, status: 'ACTIVE' },
      { row: 4, menuName: 'Roti', category: 'Makanan', price: 5000, costPrice: 1500, stockQty: 1500, description: 'a;b', status: 'ACTIVE' },
    ]);
  });
});

function response(overrides: Partial<ProductImportBasicResult> = {}): ProductImportBasicResult {
  return {
    summary: { newMenus: 1, updatedMenus: 1, unchangedMenus: 30, skippedMenus: 0, stockChanges: 1, hppChanges: 1, newMenusOutOfStock: 0 },
    menus: [
      { name: 'Kopi', action: 'NEW', rows: [2], price: null, costPrice: null, stockQty: null },
      { name: 'Es Teh', action: 'UPDATE', rows: [3], price: { old: 5000, new: 6000 }, costPrice: { old: 1500, new: 2000 }, stockQty: { old: 40, new: 5 } },
    ],
    issues: [{ row: 2, menuName: 'Kopi', level: 'WARNING', message: 'HPP kosong: laba menu ini dihitung sama dengan harga jual (modal Rp 0).' }],
    ...overrides,
  };
}

const FILE_TEXT = `${HEADER}\nCONTOH A;B;1000;;1;;\nKopi;Minuman;10000;;5;;\nEs Teh;Minuman;6000;2000;5;;`;

function renderCard() {
  return render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <ToastProvider>
        <ProductCsvBasicCard />
      </ToastProvider>
    </QueryClientProvider>,
  );
}

function pick(container: HTMLElement, text = FILE_TEXT) {
  const file = new File([text], 'menu.csv', { type: 'text/csv', lastModified: 1_700_000_000_000 });
  Object.defineProperty(file, 'text', { value: () => Promise.resolve(text) }); // jsdom belum punya File.text
  fireEvent.change(container.querySelector('input[type=file]')!, { target: { files: [file] } });
}

describe('ProductCsvBasicCard', () => {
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

  it('tombol berurutan dan tinggi 44px; tanpa kata resep, kanal, atau bahan (selain "HPP (modal bahan per porsi)")', () => {
    const { container } = renderCard();
    const buttons = screen.getAllByRole('button');
    expect(buttons.map((button) => button.textContent)).toEqual(['Unduh template', 'Pilih berkas', 'Ekspor menu']);
    for (const button of buttons) expect(button.className).toContain('h-11');
    const text = container.textContent ?? '';
    expect(text).toContain('HPP (modal bahan per porsi)');
    expect(text.replaceAll('HPP (modal bahan per porsi)', '')).not.toMatch(/resep|bahan|kanal/i);
    for (const helper of container.querySelectorAll('p')) expect(helper.className).toContain('text-[13px]');
  });

  it('Periksa dulu: ringkasan, CONTOH dilewati, stok "40 menjadi 5", N menu stoknya akan berubah, HPP pesanan lama', async () => {
    apiFetch.mockResolvedValue(response());
    const { container } = renderCard();
    pick(container);

    expect(await screen.findByText('Periksa dulu')).toBeInTheDocument();
    expect(screen.getByText(/1 menu baru, 1 menu diubah, 30 menu tidak berubah/)).toBeInTheDocument();
    expect(screen.getByText('1 baris contoh dilewati.')).toBeInTheDocument();
    expect(screen.getByText('1 menu stoknya akan berubah.')).toBeInTheDocument();
    expect(screen.getByText('HPP pesanan lama tidak berubah.')).toBeInTheDocument();
    const changes = within(screen.getByRole('list', { name: 'Perubahan menu' })).getAllByRole('listitem');
    expect(changes).toHaveLength(1);
    expect(changes[0]).toHaveTextContent('Es Teh: harga Rp 5.000 menjadi Rp 6.000');
    expect(changes[0]).toHaveTextContent('HPP Rp 1.500 menjadi Rp 2.000');
    expect(changes[0]).toHaveTextContent('stok 40 menjadi 5');
    expect(screen.getByText(/Baris 2, Kopi: HPP kosong/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Simpan' })).toBeEnabled();

    const [path, init] = apiFetch.mock.calls[0]!;
    expect(path).toBe('/products/import/preview');
    expect(init.body).toEqual({
      rows: [
        { row: 3, menuName: 'Kopi', category: 'Minuman', price: 10000, costPrice: null, stockQty: 5, description: null, status: null },
        { row: 4, menuName: 'Es Teh', category: 'Minuman', price: 6000, costPrice: 2000, stockQty: 5, description: null, status: null },
      ],
      rowErrors: [],
      fileLastModified: 1_700_000_000_000,
    });

    fireEvent.click(screen.getByRole('button', { name: 'Unduh daftar masalah (CSV)' }));
    expect(blobs).toHaveLength(1);
  });

  it('ada galat: "Simpan yang benar saja"; hasil menyebut stok 0 dan HPP pesanan', async () => {
    apiFetch.mockImplementation((path: string) =>
      Promise.resolve(
        path === '/products/import/preview'
          ? response({
              summary: { ...response().summary, skippedMenus: 1 },
              menus: [...response().menus, { name: 'Teh', action: 'SKIPPED', rows: [5], price: null, costPrice: null, stockQty: null }],
              issues: [{ row: 5, menuName: 'Teh', level: 'ERROR', message: 'Stok wajib diisi untuk menu baru.' }],
            })
          : response({
              summary: { ...response().summary, newMenusOutOfStock: 1 },
              issues: [{ row: 5, menuName: 'Teh', level: 'ERROR', message: 'Stok wajib diisi untuk menu baru.' }],
              saved: { menus: 2, failed: [] },
            }),
      ),
    );
    const { container } = renderCard();
    pick(container);
    fireEvent.click(await screen.findByRole('button', { name: 'Simpan yang benar saja (2 menu)' }));
    expect(await screen.findByText('Hasil impor')).toBeInTheDocument();
    expect(screen.getByText(/1 menu baru, 1 diubah, 30 tidak berubah, 1 baris tidak disimpan\./)).toBeInTheDocument();
    expect(screen.getByText('HPP pesanan yang sudah ada tidak berubah.')).toBeInTheDocument();
    expect(screen.getByText('1 menu baru berstok 0 tampil habis di kasir.')).toBeInTheDocument();
    expect(screen.getByText(/Baris 5, Teh: Stok wajib diisi/)).toBeInTheDocument();
  });

  it('berkas Expert ditolak tanpa pratinjau dan tanpa memanggil server', async () => {
    const { container } = renderCard();
    pick(container, `${CSV_HEADERS.join(';')}\nKopi;Minuman;10000;Gula;10;g;20;;;`);
    expect(await screen.findByRole('alert')).toHaveTextContent('Berkas ini untuk paket Expert (ada kolom bahan). Unduh template Basic.');
    expect(apiFetch).not.toHaveBeenCalled();
    expect(screen.queryByText('Periksa dulu')).not.toBeInTheDocument();
  });

  it('Ekspor menu: berkas 7 kolom; internet putus = pesan dan tidak ada berkas', async () => {
    apiFetch.mockResolvedValueOnce({
      rows: [{ menuName: 'Teh', category: 'Minuman', price: 5000, costPrice: null, stockQty: 0, description: '', isActive: true }],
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
    expect(text.replace(/^\uFEFF/, '')).toBe(`${HEADER}\r\nTeh;Minuman;5000;;0;;Aktif\r\n`);

    apiFetch.mockRejectedValueOnce(new ApiError('NETWORK_ERROR', 'x', 0));
    fireEvent.click(screen.getByRole('button', { name: 'Ekspor menu' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Internet putus. Berkas belum dibuat. Coba lagi.');
    expect(blobs).toHaveLength(1);
  });
});
