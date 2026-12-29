'use client';

import type { ProductChannel } from '@pos/shared';
import { Badge, Button, SectionCard, useToast } from '@pos/ui';
import { useQueryClient } from '@tanstack/react-query';
import { useRef, useState } from 'react';

import { ApiError, apiFetch, getApiErrorMessage } from '@/lib/api';
import { buildCsvText, downloadCsvText, guardCsvText, parseCsvText, unguardCsvText } from '@/lib/csv-file';
import { formatCsvDecimal, formatCsvRupiah, parseCsvDecimal, parseCsvRupiah } from '@/lib/csv-number';

// Tipe kontrak P-007 (produk/spesifikasi/P-007-kontrak-api.md). Ditulis lokal karena skema
// packages/shared/src/schemas/product-import.ts milik backend belum tersedia saat kartu ini dibuat.
export interface ProductImportRow {
  row: number;
  menuName: string;
  category: string | null;
  price: number | null;
  description: string | null;
  channels: ProductChannel[] | null;
  status: 'ACTIVE' | 'INACTIVE' | null;
  ingredientName: string | null;
  quantity: number | null;
  unit: 'g' | 'ml' | 'pcs' | null;
  ingredientCost: number | null;
}

export interface ProductImportRowError {
  row: number;
  menuName: string;
  message: string;
}

export interface ProductImportIssue {
  row: number;
  menuName: string;
  level: 'ERROR' | 'WARNING';
  message: string;
}

export interface ProductImportResponse {
  summary: {
    newMenus: number;
    updatedMenus: number;
    unchangedMenus: number;
    skippedMenus: number;
    newIngredients: number;
    ingredientPriceChanges: number;
    hppAffectedMenus: number;
  };
  menus: { name: string; action: 'NEW' | 'UPDATE' | 'UNCHANGED' | 'SKIPPED'; rows: number[] }[];
  issues: ProductImportIssue[];
  ingredientChanges: { name: string; oldCost: number; newCost: number; menus: number }[];
  saved?: { menus: number; ingredients: number; failed: { menuName: string; rows: number[]; message: string }[] };
}

export interface ProductExportRow {
  menuName: string;
  category: string;
  price: number;
  description: string | null;
  channels: ProductChannel[];
  isActive: boolean;
  ingredientName: string | null;
  quantity: number | null;
  unit: 'g' | 'ml' | 'pcs' | null;
  ingredientCost: number | null;
}

export const CSV_HEADERS = [
  'Nama menu',
  'Kategori',
  'Harga jual',
  'Nama bahan',
  'Jumlah',
  'Satuan',
  'Harga bahan per satuan',
  'Deskripsi',
  'Tampil di',
  'Status',
] as const;

type Column = 'menuName' | 'category' | 'price' | 'ingredientName' | 'quantity' | 'unit' | 'ingredientCost' | 'description' | 'channels' | 'status';
const COLUMN_KEYS: Column[] = ['menuName', 'category', 'price', 'ingredientName', 'quantity', 'unit', 'ingredientCost', 'description', 'channels', 'status'];
const OPTIONAL_COLUMNS = new Set<Column>(['description', 'channels', 'status']);
const OLD_FORMAT_HEADERS = new Set(['product_name', 'product name', 'is_tracked', 'recipe']);

export const MAX_DATA_ROWS = 500;
export const MAX_FILE_BYTES = 2 * 1024 * 1024;
const OLD_FORMAT_MESSAGE = 'Berkas memakai format lama. Unduh template baru.';

const CHANNEL_LABELS: Record<ProductChannel, string> = { POS: 'Kasir', QR: 'QR', WEB: 'Web' };
const CHANNEL_BY_NAME: Record<string, ProductChannel> = {
  kasir: 'POS',
  pos: 'POS',
  qr: 'QR',
  'qr meja': 'QR',
  web: 'WEB',
  website: 'WEB',
};

const normalize = (value: string) => value.trim().replace(/\s+/g, ' ').toLowerCase();

export type ParsedImportFile =
  | { ok: false; error: string }
  | {
      ok: true;
      rows: ProductImportRow[];
      rowErrors: ProductImportRowError[];
      notes: string[];
      skippedExamples: number;
    };

/** Baca isi berkas jadi baris kontrak. Galat tingkat berkas dikembalikan tanpa memanggil server. */
export function readImportFile(text: string): ParsedImportFile {
  const { delimiter, records } = parseCsvText(text);
  const [header, ...data] = records;
  if (!header) {
    return { ok: false, error: 'Berkas ini kosong. Unduh template lalu isi menu.' };
  }

  const names = header.cells.map(normalize);
  if (names.some((name) => OLD_FORMAT_HEADERS.has(name))) {
    return { ok: false, error: OLD_FORMAT_MESSAGE };
  }

  const notes: string[] = [];
  if (delimiter !== ',') {
    notes.push(`Berkas memakai ${delimiter === ';' ? 'titik koma' : 'tab'}, sudah kami baca otomatis.`);
  }

  const index = new Map<Column, number>();
  const seen = new Set<string>();
  for (const [position, name] of names.entries()) {
    if (!name) continue;
    if (seen.has(name)) {
      return { ok: false, error: `Kolom "${header.cells[position]?.trim()}" muncul dua kali. Hapus salah satunya.` };
    }
    seen.add(name);
    const known = CSV_HEADERS.findIndex((title) => title.toLowerCase() === name);
    if (known >= 0) {
      index.set(COLUMN_KEYS[known]!, position);
    } else {
      notes.push(`Kolom "${header.cells[position]?.trim()}" tidak dikenal dan diabaikan.`);
    }
  }

  const missing = CSV_HEADERS.filter((_, i) => !OPTIONAL_COLUMNS.has(COLUMN_KEYS[i]!) && !index.has(COLUMN_KEYS[i]!));
  if (missing.length > 0) {
    return { ok: false, error: `Kolom ${missing.join(', ')} tidak ada. Unduh template baru.` };
  }

  const rows: ProductImportRow[] = [];
  const rowErrors: ProductImportRowError[] = [];
  let skippedExamples = 0;

  for (const record of data) {
    const cell = (key: Column) => {
      const position = index.get(key);
      return position === undefined ? '' : (record.cells[position] ?? '').trim();
    };
    const text = (key: Column) => {
      const value = unguardCsvText(cell(key));
      return value === '' ? null : value;
    };

    const menuName = text('menuName') ?? '';
    if (menuName.toUpperCase().startsWith('CONTOH')) {
      skippedExamples += 1;
      continue;
    }
    if (rows.length + rowErrors.length >= MAX_DATA_ROWS) {
      return { ok: false, error: `Berkas berisi lebih dari ${MAX_DATA_ROWS} baris menu. Bagi menjadi beberapa berkas lalu impor satu per satu.` };
    }

    const errors: string[] = [];
    const read = <T,>(key: Column, label: string, parse: (raw: string) => T): T | null => {
      const raw = cell(key);
      if (!raw) return null;
      try {
        return parse(raw);
      } catch (error) {
        errors.push(`${label}: ${(error as Error).message}`);
        return null;
      }
    };

    if (!menuName) errors.push('Nama menu kosong. Isi nama menu.');
    if (menuName.length > 80) errors.push('Nama menu lebih dari 80 huruf. Persingkat.');

    const unit = read('unit', 'Satuan', (raw) => {
      const value = raw.toLowerCase();
      if (value !== 'g' && value !== 'ml' && value !== 'pcs') {
        throw new Error(`"${raw}" tidak dikenal. Pakai g, ml, atau pcs.`);
      }
      return value;
    });
    const channels = read('channels', 'Tampil di', (raw) => {
      const list = raw.split('|').map(normalize).filter(Boolean);
      const unknown = list.filter((name) => !CHANNEL_BY_NAME[name]);
      if (unknown.length > 0) {
        throw new Error(`"${unknown.join(', ')}" tidak dikenal. Pakai Kasir, QR, atau Web dipisah |.`);
      }
      return [...new Set(list.map((name) => CHANNEL_BY_NAME[name]!))];
    });
    const status = read('status', 'Status', (raw) => {
      const value = normalize(raw);
      if (value === 'aktif') return 'ACTIVE' as const;
      if (value === 'nonaktif' || value === 'non aktif' || value === 'tidak aktif') return 'INACTIVE' as const;
      throw new Error(`"${raw}" tidak dikenal. Tulis Aktif atau Nonaktif.`);
    });

    const row: ProductImportRow = {
      row: record.line,
      menuName,
      category: text('category'),
      price: read('price', 'Harga jual', parseCsvRupiah),
      description: text('description'),
      channels,
      status,
      ingredientName: text('ingredientName'),
      quantity: read('quantity', 'Jumlah', (raw) => parseCsvDecimal(raw)),
      unit,
      ingredientCost: read('ingredientCost', 'Harga bahan per satuan', (raw) => parseCsvDecimal(raw, { allowZero: true })),
    };

    // Batas panjang skema server: dilanggar = seluruh permintaan ditolak, jadi dijadikan galat baris di sini.
    if ((row.category?.length ?? 0) > 80) errors.push('Kategori lebih dari 80 huruf. Persingkat.');
    if ((row.ingredientName?.length ?? 0) > 80) errors.push('Nama bahan lebih dari 80 huruf. Persingkat.');
    if ((row.description?.length ?? 0) > 200) errors.push('Deskripsi lebih dari 200 huruf. Persingkat.');

    if (errors.length > 0) {
      rowErrors.push({ row: record.line, menuName: menuName.slice(0, 200), message: errors.join(' ').slice(0, 500) });
    } else {
      rows.push(row);
    }
  }

  if (rows.length + rowErrors.length === 0) {
    return { ok: false, error: 'Berkas ini belum berisi menu. Isi baris di bawah contoh.' };
  }
  return { ok: true, rows, rowErrors, notes, skippedExamples };
}

export function exportRowsToCsv(rows: ProductExportRow[]): string {
  return buildCsvText([
    CSV_HEADERS,
    ...rows.map((row) => [
      guardCsvText(row.menuName),
      guardCsvText(row.category),
      formatCsvRupiah(row.price),
      guardCsvText(row.ingredientName ?? ''),
      row.quantity === null ? '' : formatCsvDecimal(row.quantity),
      guardCsvText(row.unit ?? ''),
      row.ingredientCost === null ? '' : formatCsvDecimal(row.ingredientCost),
      guardCsvText(row.description ?? ''),
      row.channels.map((channel) => CHANNEL_LABELS[channel]).join('|'),
      row.isActive ? 'Aktif' : 'Nonaktif',
    ]),
  ]);
}

/** Template statis, sama untuk semua tenant: satu menu 3 bahan dan satu menu tanpa resep. */
export const TEMPLATE_CSV = buildCsvText([
  CSV_HEADERS,
  ['CONTOH Es Kopi Susu', 'Minuman', '18000', 'Kopi bubuk', '15', 'g', '180', 'Kopi susu gula aren', 'Kasir|QR|Web', 'Aktif'],
  ['CONTOH Es Kopi Susu', 'Minuman', '18000', 'Susu segar', '120', 'ml', '18,5', 'Kopi susu gula aren', 'Kasir|QR|Web', 'Aktif'],
  ['CONTOH Es Kopi Susu', 'Minuman', '18000', 'Gula aren cair', '20', 'ml', '45', 'Kopi susu gula aren', 'Kasir|QR|Web', 'Aktif'],
  ['CONTOH Air Mineral', 'Minuman', '5000', '', '', '', '', 'Botol 600 ml', 'Kasir|QR|Web', 'Aktif'],
]);

const rupiah = (value: number) => `Rp ${value.toLocaleString('id-ID', { maximumFractionDigits: 4 })}`;
const isNetworkError = (error: unknown) => error instanceof ApiError && error.code === 'NETWORK_ERROR';

type Busy = 'export' | 'preview' | 'import' | null;
type ReadyFile = Extract<ParsedImportFile, { ok: true }>;

export function ProductCsvCard() {
  const queryClient = useQueryClient();
  const { toast } = useToast();
  const fileInputRef = useRef<HTMLInputElement>(null);
  const savingRef = useRef(false);
  const [busy, setBusy] = useState<Busy>(null);
  const [message, setMessage] = useState('');
  const [file, setFile] = useState<ReadyFile | null>(null);
  const [updatePrices, setUpdatePrices] = useState(false);
  const [preview, setPreview] = useState<ProductImportResponse | null>(null);
  const [result, setResult] = useState<ProductImportResponse | null>(null);

  function reset() {
    setFile(null);
    setPreview(null);
    setResult(null);
    setUpdatePrices(false);
  }

  function body(ready: ReadyFile, prices: boolean) {
    return { rows: ready.rows, rowErrors: ready.rowErrors, updateIngredientPrices: prices };
  }

  async function runPreview(ready: ReadyFile, prices: boolean) {
    setBusy('preview');
    setMessage('');
    setResult(null);
    try {
      if (ready.rows.length === 0) {
        // Semua baris salah baca: tidak ada yang bisa diperiksa server (rows minimal 1).
        setPreview(localPreview(ready.rowErrors));
      } else {
        setPreview(await apiFetch<ProductImportResponse>('/products/import/preview', { method: 'POST', body: body(ready, prices) }));
      }
    } catch (error) {
      setPreview(null);
      setMessage(isNetworkError(error) ? 'Internet putus. Belum ada yang tersimpan. Coba lagi.' : getApiErrorMessage(error));
    } finally {
      setBusy(null);
    }
  }

  async function pickFile(picked: File) {
    reset();
    setMessage('');
    if (picked.size > MAX_FILE_BYTES) {
      setMessage('Berkas lebih dari 2 MB. Bagi menjadi beberapa berkas lalu impor satu per satu.');
      return;
    }
    const parsed = readImportFile(await picked.text());
    if (!parsed.ok) {
      setMessage(parsed.error);
      return;
    }
    setFile(parsed);
    await runPreview(parsed, false);
  }

  async function save() {
    // Ref, bukan state: dua ketukan cepat sebelum render ulang tetap hanya satu permintaan.
    if (!file || savingRef.current) return;
    savingRef.current = true;
    setBusy('import');
    setMessage('');
    try {
      const saved = await apiFetch<ProductImportResponse>('/products/import', { method: 'POST', body: body(file, updatePrices) });
      setPreview(null);
      setResult(saved);
      toast('Impor selesai.', 'success');
    } catch (error) {
      // Tidak mengulang otomatis: pemilik memilih berkas yang sama lagi untuk diperiksa ulang.
      reset();
      setMessage(
        isNetworkError(error)
          ? 'Internet putus. Kami belum tahu apakah sebagian sudah tersimpan. Sambungkan lalu pilih berkas yang sama untuk diperiksa lagi.'
          : getApiErrorMessage(error),
      );
    } finally {
      for (const key of ['products', 'categories', 'ingredients', 'dashboard']) {
        void queryClient.invalidateQueries({ queryKey: [key] });
      }
      savingRef.current = false;
      setBusy(null);
    }
  }

  async function exportMenus() {
    setBusy('export');
    setMessage('');
    try {
      const data = await apiFetch<{ rows: ProductExportRow[] }>('/products/export');
      downloadCsvText(`menu-resep-${new Date().toISOString().slice(0, 10)}.csv`, exportRowsToCsv(data.rows));
      toast('Berkas menu diunduh.', 'success');
    } catch (error) {
      setMessage(isNetworkError(error) ? 'Internet putus. Berkas belum dibuat. Coba lagi.' : getApiErrorMessage(error));
    } finally {
      setBusy(null);
    }
  }

  const errorCount = preview?.issues.filter((issue) => issue.level === 'ERROR').length ?? 0;
  const savableMenus = preview?.menus.filter((menu) => menu.action !== 'SKIPPED').length ?? 0;

  return (
    <SectionCard title="Impor / ekspor menu dan resep (CSV)" action={<Badge tone="muted">CSV</Badge>}>
      <p className="text-[13px] leading-relaxed text-muted">
        Satu baris per bahan di resep. Dari berkas ini kami hitung HPP (modal bahan per porsi) tiap menu. Menu tanpa
        resep cukup satu baris dengan kolom bahan kosong.
      </p>

      <div className="mt-3 flex flex-wrap gap-2">
        <Button className="h-11 text-[13px]" onClick={() => downloadCsvText('template-menu-resep.csv', TEMPLATE_CSV)} disabled={busy !== null}>
          Unduh template
        </Button>
        <Button className="h-11 text-[13px]" variant="dark" onClick={() => fileInputRef.current?.click()} disabled={busy !== null}>
          Pilih berkas
        </Button>
        <Button className="h-11 text-[13px]" onClick={() => void exportMenus()} disabled={busy !== null}>
          {busy === 'export' ? 'Menyiapkan berkas...' : 'Ekspor menu'}
        </Button>
        <input
          ref={fileInputRef}
          type="file"
          accept=".csv,text/csv"
          aria-label="Berkas CSV menu"
          className="hidden"
          onChange={(event) => {
            const picked = event.target.files?.[0];
            event.target.value = '';
            if (picked) void pickFile(picked);
          }}
        />
      </div>

      {busy === 'preview' && <p className="mt-3 text-[13px] text-muted">Memeriksa berkas...</p>}
      {message && (
        <p role="alert" className="mt-3 text-[13px] text-out">
          {message}
        </p>
      )}

      {preview && file && (
        <div className="mt-3 rounded-lg border border-line p-3">
          <h4 className="text-[14px] font-bold text-ink">Periksa dulu</h4>
          <p className="mt-1 text-[13px] text-ink">
            {preview.summary.newMenus} menu baru, {preview.summary.updatedMenus} menu diubah, {preview.summary.unchangedMenus} menu
            tidak berubah, {preview.summary.newIngredients} bahan baru. Belum ada yang tersimpan.
          </p>
          {[...file.notes, ...(file.skippedExamples > 0 ? [`${file.skippedExamples} baris contoh dilewati.`] : [])].map((note) => (
            <p key={note} className="mt-1 text-[13px] text-muted">
              {note}
            </p>
          ))}
          {preview.summary.skippedMenus > 0 && (
            <p className="mt-1 text-[13px] text-out">{preview.summary.skippedMenus} menu dilewati karena ada baris yang salah.</p>
          )}

          <label className="mt-3 flex min-h-11 items-center gap-2 text-[13px] text-ink">
            <input
              type="checkbox"
              className="h-5 w-5"
              checked={updatePrices}
              disabled={busy !== null}
              onChange={(event) => {
                setUpdatePrices(event.target.checked);
                void runPreview(file, event.target.checked);
              }}
            />
            Perbarui harga bahan yang sudah ada
          </label>
          {updatePrices && preview.ingredientChanges.length > 0 && (
            <div className="mt-1 text-[13px] text-ink">
              {preview.ingredientChanges.map((change) => (
                <p key={change.name}>
                  {change.name}: {rupiah(change.oldCost)} jadi {rupiah(change.newCost)}
                </p>
              ))}
              <p className="text-muted">Mengubah HPP {preview.summary.hppAffectedMenus} menu.</p>
            </div>
          )}

          {preview.issues.length > 0 && (
            <ul aria-label="Daftar masalah" className="mt-3 max-h-72 space-y-1 overflow-y-auto rounded-lg bg-soft p-2">
              {preview.issues.map((issue, i) => (
                <li key={`${issue.row}-${i}`} className="text-[13px] text-ink">
                  <Badge tone={issue.level === 'ERROR' ? 'out' : 'low'}>{issue.level === 'ERROR' ? 'Salah' : 'Perhatikan'}</Badge>{' '}
                  Baris {issue.row}, {issue.menuName || '(tanpa nama)'}: {issue.message}
                </li>
              ))}
            </ul>
          )}

          <div className="mt-3 flex flex-wrap gap-2">
            <Button className="h-11 text-[13px]" variant="dark" onClick={() => void save()} disabled={busy !== null || savableMenus === 0}>
              {busy === 'import' ? 'Menyimpan...' : errorCount === 0 ? 'Simpan' : `Simpan yang benar saja (${savableMenus} menu)`}
            </Button>
            <Button className="h-11 text-[13px]" onClick={reset} disabled={busy !== null}>
              Batal
            </Button>
            {preview.issues.length > 0 && (
              <Button
                className="h-11 text-[13px]"
                variant="ghost"
                onClick={() => downloadCsvText('daftar-masalah.csv', issuesToCsv(preview.issues))}
              >
                Unduh daftar masalah (CSV)
              </Button>
            )}
          </div>
        </div>
      )}

      {result && <ImportResult result={result} onRecheck={file ? () => void runPreview(file, updatePrices) : undefined} onClose={reset} />}
    </SectionCard>
  );
}

function ImportResult({ result, onRecheck, onClose }: { result: ProductImportResponse; onRecheck?: () => void; onClose: () => void }) {
  const notSaved: ProductImportIssue[] = [
    ...result.issues.filter((issue) => issue.level === 'ERROR'),
    ...(result.saved?.failed ?? []).map((item) => ({
      row: item.rows[0] ?? 0,
      menuName: item.menuName,
      level: 'ERROR' as const,
      message: item.message,
    })),
  ];
  const failedMenus = result.summary.skippedMenus + (result.saved?.failed.length ?? 0);
  const newIngredients = result.saved?.ingredients ?? result.summary.newIngredients;

  return (
    <div className="mt-3 rounded-lg border border-line p-3">
      <h4 className="text-[14px] font-bold text-ink">Hasil impor</h4>
      <p className="mt-1 text-[13px] text-ink">
        {result.summary.newMenus} menu baru, {result.summary.updatedMenus} diubah, {newIngredients} bahan baru dibuat. {failedMenus} gagal.
      </p>
      {newIngredients > 0 && <p className="mt-1 text-[13px] text-low">{newIngredients} bahan baru berstok 0. Isi stok di Inventory.</p>}
      <p className="mt-1 text-[13px] text-muted">Salah? Ubah di Produk dan Inventory.</p>

      {notSaved.length > 0 && (
        <ul aria-label="Baris tidak disimpan" className="mt-3 max-h-72 space-y-1 overflow-y-auto rounded-lg bg-soft p-2">
          {notSaved.map((issue, i) => (
            <li key={`${issue.row}-${i}`} className="text-[13px] text-out">
              Baris {issue.row}, {issue.menuName || '(tanpa nama)'}: {issue.message}
            </li>
          ))}
        </ul>
      )}

      <div className="mt-3 flex flex-wrap gap-2">
        <Button className="h-11 text-[13px]" variant="dark" onClick={onClose}>
          Selesai
        </Button>
        {notSaved.length > 0 && (
          <>
            <Button className="h-11 text-[13px]" onClick={() => downloadCsvText('baris-tidak-disimpan.csv', issuesToCsv(notSaved))}>
              Unduh baris tidak disimpan (CSV)
            </Button>
            {onRecheck && (
              <Button className="h-11 text-[13px]" variant="ghost" onClick={onRecheck}>
                Periksa lagi dengan berkas yang sama
              </Button>
            )}
          </>
        )}
      </div>
    </div>
  );
}

function localPreview(rowErrors: ProductImportRowError[]): ProductImportResponse {
  const names = new Set(rowErrors.map((error) => normalize(error.menuName)));
  return {
    summary: { newMenus: 0, updatedMenus: 0, unchangedMenus: 0, skippedMenus: names.size, newIngredients: 0, ingredientPriceChanges: 0, hppAffectedMenus: 0 },
    menus: [],
    issues: rowErrors.map((error) => ({ ...error, level: 'ERROR' as const })),
    ingredientChanges: [],
  };
}

export function issuesToCsv(issues: ProductImportIssue[]): string {
  return buildCsvText([
    ['Baris', 'Menu', 'Jenis', 'Alasan'],
    ...issues.map((issue) => [String(issue.row), guardCsvText(issue.menuName), issue.level === 'ERROR' ? 'Salah' : 'Perhatikan', guardCsvText(issue.message)]),
  ]);
}
