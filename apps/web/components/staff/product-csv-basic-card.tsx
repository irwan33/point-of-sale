'use client';

import {
  PRODUCT_IMPORT_EXPERT_FILE_IN_BASIC,
  type ProductBasicExportRow,
  type ProductImportBasicRequest,
  type ProductImportBasicResult,
  type ProductImportBasicRow,
  type ProductImportIssue,
} from '@pos/shared';
import { Badge, Button, SectionCard, useToast } from '@pos/ui';
import { useQueryClient } from '@tanstack/react-query';
import { useRef, useState } from 'react';

import { apiFetch, getApiErrorMessage } from '@/lib/api';
import { buildCsvText, downloadCsvText, guardCsvText } from '@/lib/csv-file';
import { formatCsvRupiah, parseCsvRupiah, parseCsvWholeNumber } from '@/lib/csv-number';

import {
  IssueList,
  issueText,
  isNetworkError,
  issuesToCsv,
  MAX_FILE_BYTES,
  normalize,
  type ProductImportRowError,
  readCsvMenuTable,
  readStatus,
} from './product-csv-card';
import { ReplaceAllToggle, ReplaceAllWarning } from './product-csv-replace';

// Format Basic P-008: 7 kolom, satu baris per menu, tanpa kolom bahan atau kanal.
export const BASIC_CSV_HEADERS = ['Nama menu', 'Kategori', 'Harga jual', 'HPP (modal bahan per porsi)', 'Stok', 'Deskripsi', 'Status'] as const;

type BasicColumn = 'menuName' | 'category' | 'price' | 'costPrice' | 'stockQty' | 'description' | 'status';
const BASIC_COLUMNS: { key: BasicColumn; title: string; optional?: boolean }[] = [
  { key: 'menuName', title: 'Nama menu' },
  { key: 'category', title: 'Kategori' },
  { key: 'price', title: 'Harga jual' },
  { key: 'costPrice', title: 'HPP (modal bahan per porsi)', optional: true },
  { key: 'stockQty', title: 'Stok', optional: true },
  { key: 'description', title: 'Deskripsi', optional: true },
  { key: 'status', title: 'Status', optional: true },
];
const EXPERT_ONLY_HEADERS = ['nama bahan', 'jumlah', 'satuan', 'harga bahan per satuan'];

export type ParsedBasicFile =
  | { ok: false; error: string }
  | { ok: true; rows: ProductImportBasicRow[]; rowErrors: ProductImportRowError[]; notes: string[]; skippedExamples: number };

/** Stok minus dikirim apa adanya: server yang menilai (sama dengan stok tersimpan = tidak berubah). */
function readStock(raw: string): number {
  return raw.startsWith('-') ? 0 - parseCsvWholeNumber(raw.slice(1), 'Stok') : parseCsvWholeNumber(raw, 'Stok');
}

export function readBasicImportFile(text: string): ParsedBasicFile {
  const table = readCsvMenuTable(text, BASIC_COLUMNS, (names) =>
    names.some((name) => EXPERT_ONLY_HEADERS.includes(name)) ? PRODUCT_IMPORT_EXPERT_FILE_IN_BASIC : null,
  );
  if (!table.ok) return table;

  const rows: ProductImportBasicRow[] = [];
  const rowErrors: ProductImportRowError[] = [];
  for (const { line, menuName, errors, text: textOf, read } of table.records) {
    const row: ProductImportBasicRow = {
      row: line,
      menuName,
      category: textOf('category'),
      price: read('price', 'Harga jual', parseCsvRupiah),
      costPrice: read('costPrice', 'HPP', (raw) => parseCsvWholeNumber(raw, 'HPP')),
      stockQty: read('stockQty', 'Stok', readStock),
      description: textOf('description'),
      status: read('status', 'Status', readStatus),
    };
    if ((row.category?.length ?? 0) > 40) errors.push('Kategori lebih dari 40 huruf. Persingkat.');
    if ((row.description?.length ?? 0) > 200) errors.push('Deskripsi lebih dari 200 huruf. Persingkat.');

    if (errors.length > 0) {
      rowErrors.push({ row: line, menuName: menuName.slice(0, 200), message: errors.join(' ').slice(0, 500) });
    } else {
      rows.push(row);
    }
  }
  return { ok: true, rows, rowErrors, notes: table.notes, skippedExamples: table.skippedExamples };
}

const numberOrEmpty = (value: number | null) => (value === null ? '' : String(value));

export function basicExportRowsToCsv(rows: ProductBasicExportRow[]): string {
  return buildCsvText([
    BASIC_CSV_HEADERS,
    ...rows.map((row) => [
      guardCsvText(row.menuName),
      guardCsvText(row.category),
      formatCsvRupiah(row.price),
      numberOrEmpty(row.costPrice),
      numberOrEmpty(row.stockQty),
      guardCsvText(row.description ?? ''),
      row.isActive ? 'Aktif' : 'Nonaktif',
    ]),
  ]);
}

/** Template statis, sama untuk semua tenant: satu menu ber-HPP dan Stok, satu tanpa HPP. */
export const BASIC_TEMPLATE_CSV = buildCsvText([
  BASIC_CSV_HEADERS,
  ['CONTOH Es Teh Manis', 'Minuman', '5000', '1500', '50', 'Teh melati dan gula pasir', 'Aktif'],
  ['CONTOH Kerupuk', 'Camilan', '2000', '', '30', '', 'Aktif'],
]);

const rupiah = (value: number | null) => (value === null ? 'kosong' : `Rp ${value.toLocaleString('id-ID')}`);

function changeText(menu: ProductImportBasicResult['menus'][number]): string {
  return [
    menu.price && `harga ${rupiah(menu.price.old)} menjadi ${rupiah(menu.price.new)}`,
    menu.costPrice && `HPP ${rupiah(menu.costPrice.old)} menjadi ${rupiah(menu.costPrice.new)}`,
    menu.stockQty && `stok ${menu.stockQty.old ?? 'kosong'} menjadi ${menu.stockQty.new}`,
  ]
    .filter(Boolean)
    .join(', ');
}

type Busy = 'export' | 'preview' | 'import' | null;
type ReadyFile = Extract<ParsedBasicFile, { ok: true }> & { lastModified: number | null };

export function ProductCsvBasicCard() {
  const queryClient = useQueryClient();
  const { toast } = useToast();
  const fileInputRef = useRef<HTMLInputElement>(null);
  const savingRef = useRef(false);
  const [busy, setBusy] = useState<Busy>(null);
  const [message, setMessage] = useState('');
  const [file, setFile] = useState<ReadyFile | null>(null);
  const [preview, setPreview] = useState<ProductImportBasicResult | null>(null);
  const [result, setResult] = useState<ProductImportBasicResult | null>(null);
  const [replaceAll, setReplaceAll] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);

  function reset() {
    setConfirmDelete(false);
    setFile(null);
    setPreview(null);
    setResult(null);
  }

  const body = (ready: ReadyFile, replace = replaceAll): ProductImportBasicRequest => ({
    rows: ready.rows,
    rowErrors: ready.rowErrors,
    fileLastModified: ready.lastModified,
    ...(replace ? { replaceAll: true } : {}),
  });

  async function runPreview(ready: ReadyFile, replace = replaceAll) {
    setBusy('preview');
    setMessage('');
    setResult(null);
    try {
      setPreview(
        ready.rows.length === 0
          ? localPreview(ready.rowErrors) // Semua baris salah baca: server butuh minimal 1 baris.
          : await apiFetch<ProductImportBasicResult>('/products/import/preview', { method: 'POST', body: body(ready, replace) }),
      );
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
    const parsed = readBasicImportFile(await picked.text());
    if (!parsed.ok) {
      setMessage(parsed.error);
      return;
    }
    const ready = { ...parsed, lastModified: Number.isSafeInteger(picked.lastModified) && picked.lastModified > 0 ? picked.lastModified : null };
    setFile(ready);
    await runPreview(ready);
  }

  async function save() {
    // Ref, bukan state: dua ketukan cepat sebelum render ulang tetap hanya satu permintaan.
    if (!file || savingRef.current) return;
    savingRef.current = true;
    setBusy('import');
    setMessage('');
    try {
      const saved = await apiFetch<ProductImportBasicResult>('/products/import', { method: 'POST', body: body(file) });
      setPreview(null);
      setResult(saved);
      toast('Impor selesai.', 'success');
    } catch (error) {
      reset();
      setMessage(
        isNetworkError(error)
          ? 'Internet putus. Kami belum tahu apakah sebagian sudah tersimpan. Sambungkan lalu pilih berkas yang sama untuk diperiksa lagi.'
          : getApiErrorMessage(error),
      );
    } finally {
      for (const key of ['products', 'categories', 'dashboard']) {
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
      // Berkas baru dibuat setelah seluruh data diterima: putus di tengah = tidak ada berkas separuh.
      const data = await apiFetch<{ rows: ProductBasicExportRow[] }>('/products/export');
      downloadCsvText(`menu-${new Date().toISOString().slice(0, 10)}.csv`, basicExportRowsToCsv(data.rows));
      toast('Berkas menu diunduh.', 'success');
    } catch (error) {
      setMessage(isNetworkError(error) ? 'Internet putus. Berkas belum dibuat. Coba lagi.' : getApiErrorMessage(error));
    } finally {
      setBusy(null);
    }
  }

  const errorCount = preview?.issues.filter((issue) => issue.level === 'ERROR').length ?? 0;
  const savableMenus = preview?.menus.filter((menu) => menu.action !== 'SKIPPED').length ?? 0;
  const changedMenus = preview?.menus.filter((menu) => menu.action === 'UPDATE' && changeText(menu)) ?? [];
  const removedCount = replaceAll ? (preview?.summary.removedMenus ?? 0) : 0;
  const replaceBlocked = replaceAll && (errorCount > 0 || (removedCount > 0 && !confirmDelete));

  return (
    <SectionCard title="Impor dan ekspor menu (CSV)" action={<Badge tone="muted">CSV</Badge>}>
      <p className="text-[13px] leading-relaxed text-muted">
        Satu baris per menu: Nama menu, Kategori, Harga jual, HPP (modal bahan per porsi), Stok, Deskripsi, Status. Stok yang
        diisi menggantikan stok menu yang sudah ada; sel kosong tidak mengubah apa pun.
      </p>

      <ReplaceAllToggle
        checked={replaceAll}
        disabled={busy !== null}
        onChange={(checked) => {
          setReplaceAll(checked);
          setConfirmDelete(false);
          if (file) void runPreview(file, checked);
        }}
      />

      <div className="mt-3 flex flex-wrap gap-2">
        <Button className="h-11 text-[13px]" onClick={() => downloadCsvText('template-menu.csv', BASIC_TEMPLATE_CSV)} disabled={busy !== null}>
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
            tidak berubah. Belum ada yang tersimpan.
          </p>
          {[...file.notes, ...(file.skippedExamples > 0 ? [`${file.skippedExamples} baris contoh dilewati.`] : [])].map((note) => (
            <p key={note} className="mt-1 text-[13px] text-muted">
              {note}
            </p>
          ))}
          {preview.summary.skippedMenus > 0 && (
            <p className="mt-1 text-[13px] text-out">{preview.summary.skippedMenus} menu dilewati karena ada baris yang salah.</p>
          )}
          {preview.summary.stockChanges > 0 && (
            <p className="mt-1 text-[13px] font-semibold text-low">{preview.summary.stockChanges} menu stoknya akan berubah.</p>
          )}
          {preview.summary.hppChanges > 0 && <p className="mt-1 text-[13px] text-muted">HPP pesanan lama tidak berubah.</p>}

          {changedMenus.length > 0 && (
            <ul aria-label="Perubahan menu" className="mt-2 max-h-72 space-y-1 overflow-y-auto text-[13px] text-ink">
              {changedMenus.map((menu) => (
                <li key={menu.name}>
                  {menu.name}: {changeText(menu)}
                </li>
              ))}
            </ul>
          )}

          {replaceAll && errorCount === 0 && (
            <ReplaceAllWarning count={removedCount} names={preview.removedNames ?? []} confirmed={confirmDelete} onConfirm={setConfirmDelete} />
          )}

          <IssueList issues={preview.issues} />

          <div className="mt-3 flex flex-wrap gap-2">
            <Button className="h-11 text-[13px]" variant="dark" onClick={() => void save()} disabled={busy !== null || savableMenus === 0 || replaceBlocked}>
              {busy === 'import'
                ? 'Menyimpan...'
                : removedCount > 0
                  ? `Simpan dan hapus ${removedCount} menu permanen`
                  : errorCount === 0
                    ? 'Simpan'
                    : `Simpan yang benar saja (${savableMenus} menu)`}
            </Button>
            <Button className="h-11 text-[13px]" onClick={reset} disabled={busy !== null}>
              Batal
            </Button>
            {preview.issues.length > 0 && (
              <Button className="h-11 text-[13px]" variant="ghost" onClick={() => downloadCsvText('daftar-masalah.csv', issuesToCsv(preview.issues))}>
                Unduh daftar masalah (CSV)
              </Button>
            )}
          </div>
        </div>
      )}

      {result && <BasicImportResult result={result} onClose={reset} />}
    </SectionCard>
  );
}

function BasicImportResult({ result, onClose }: { result: ProductImportBasicResult; onClose: () => void }) {
  const notSaved: ProductImportIssue[] = [
    ...result.issues.filter((issue) => issue.level === 'ERROR'),
    ...(result.saved?.failed ?? []).map((item) => ({ row: item.rows[0] ?? 0, menuName: item.menuName, level: 'ERROR' as const, message: item.message })),
  ];
  const { summary } = result;

  return (
    <div className="mt-3 rounded-lg border border-line p-3">
      <h4 className="text-[14px] font-bold text-ink">Hasil impor</h4>
      <p className="mt-1 text-[13px] text-ink">
        {summary.newMenus} menu baru, {summary.updatedMenus} diubah, {summary.unchangedMenus} tidak berubah, {notSaved.length} baris tidak disimpan.
      </p>
      {summary.hppChanges > 0 && <p className="mt-1 text-[13px] text-muted">HPP pesanan yang sudah ada tidak berubah.</p>}
      {summary.newMenusOutOfStock > 0 && (
        <p className="mt-1 text-[13px] text-low">{summary.newMenusOutOfStock} menu baru berstok 0 tampil habis di kasir.</p>
      )}
      {(result.saved?.removed ?? 0) > 0 && <p className="mt-1 text-[13px] font-semibold text-out">{result.saved?.removed} menu lama dihapus permanen.</p>}
      <p className="mt-1 text-[13px] text-muted">Salah? Ubah di layar Produk.</p>

      {notSaved.length > 0 && (
        <ul aria-label="Baris tidak disimpan" className="mt-3 max-h-72 space-y-1 overflow-y-auto rounded-lg bg-soft p-2">
          {notSaved.map((issue, i) => (
            <li key={`${issue.row}-${i}`} className="text-[13px] text-out">
              {issueText(issue)}
            </li>
          ))}
        </ul>
      )}

      <div className="mt-3 flex flex-wrap gap-2">
        <Button className="h-11 text-[13px]" variant="dark" onClick={onClose}>
          Selesai
        </Button>
        {notSaved.length > 0 && (
          <Button className="h-11 text-[13px]" onClick={() => downloadCsvText('baris-tidak-disimpan.csv', issuesToCsv(notSaved))}>
            Unduh baris tidak disimpan (CSV)
          </Button>
        )}
      </div>
    </div>
  );
}

function localPreview(rowErrors: ProductImportRowError[]): ProductImportBasicResult {
  return {
    summary: {
      newMenus: 0,
      updatedMenus: 0,
      unchangedMenus: 0,
      skippedMenus: new Set(rowErrors.map((error) => normalize(error.menuName))).size,
      stockChanges: 0,
      hppChanges: 0,
      newMenusOutOfStock: 0,
    },
    menus: [],
    issues: rowErrors.map((error) => ({ ...error, level: 'ERROR' as const })),
  };
}
