'use client';

import { PRODUCT_CHANNELS, type ProductChannel } from '@pos/shared';
import { Badge, Button, SectionCard, useToast } from '@pos/ui';
import { useQueryClient } from '@tanstack/react-query';
import { useRef, useState } from 'react';

import { apiFetch, apiFetchResult, getApiErrorMessage } from '@/lib/api';
import type { CategoryDto, IngredientDto, ProductDto } from '@/lib/types';

const HEADERS = [
  'product_name',
  'description',
  'category',
  'price',
  'image_url',
  'is_tracked',
  'channels',
  'recipe',
  'hpp',
  'margin_percent',
  'capacity',
  'stock_status',
] as const;

function productRow(product: ProductDto): string[] {
  return [
    product.name,
    product.description,
    product.category.name,
    String(product.price),
    product.imageUrl,
    String(product.isTracked),
    PRODUCT_CHANNELS.filter((channel) => product.publishedChannels[channel]).join('|'),
    product.recipe.map((item) => `${item.ingredientName}=${item.quantity}`).join('; '),
    product.hpp === null ? '' : String(product.hpp),
    product.marginPercent === null ? '' : String(product.marginPercent),
    product.capacity === null ? '' : String(product.capacity),
    product.stockStatus,
  ];
}

/**
 * Satu baris contoh dari data toko: produk aktif pertama yang punya resep (kolom hitungan dikosongkan
 * karena diabaikan saat impor). Tanpa produk beresep: contoh memakai bahan pertama di Inventory;
 * tanpa bahan: produk tanpa pelacakan stok agar tetap lolos impor.
 */
export function templateRow(products: ProductDto[], ingredients: IngredientDto[]): string[] {
  const sample = products.find((product) => product.isActive && product.isTracked && product.recipe.length > 0);
  if (sample) {
    return [...productRow(sample).slice(0, 8), '', '', '', ''];
  }

  const ingredient = ingredients[0];
  return [
    'Contoh Produk',
    'Deskripsi produk',
    products[0]?.category.name ?? 'Menu',
    '25000',
    '',
    ingredient ? 'true' : 'false',
    'POS|QR|WEB',
    ingredient ? `${ingredient.name}=1` : '',
    '',
    '',
    '',
    '',
  ];
}

async function fetchAll<T>(path: string, extraQuery = ''): Promise<T[]> {
  const items: T[] = [];
  let page = 1;
  let totalPages = 1;

  do {
    const result = await apiFetchResult<T[]>(`${path}?limit=100&page=${page}${extraQuery}`);
    items.push(...result.data);
    totalPages = result.meta?.totalPages ?? 1;
    page += 1;
  } while (page <= totalPages && page <= 20);

  return items;
}

interface ImportError {
  row: number;
  product: string;
  message: string;
}

interface ImportResult {
  success: number;
  errors: ImportError[];
}

function csvEscape(value: string): string {
  if (/[",\r\n]/.test(value)) {
    return `"${value.replace(/"/g, '""')}"`;
  }

  return value;
}

function buildCsv(rows: readonly string[][]): string {
  return rows.map((row) => row.map(csvEscape).join(',')).join('\r\n') + '\r\n';
}

function downloadCsv(filename: string, csv: string): void {
  const blob = new Blob([`\uFEFF${csv}`], {
    type: 'text/csv;charset=utf-8;',
  });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  anchor.click();
  URL.revokeObjectURL(url);
}

function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let inQuotes = false;

  for (let index = 0; index < text.length; index += 1) {
    const char = text[index];

    if (inQuotes) {
      if (char === '"') {
        if (text[index + 1] === '"') {
          field += '"';
          index += 1;
        } else {
          inQuotes = false;
        }
      } else {
        field += char;
      }
      continue;
    }

    if (char === '"') {
      inQuotes = true;
    } else if (char === ',') {
      row.push(field);
      field = '';
    } else if (char === '\n') {
      row.push(field);
      rows.push(row);
      row = [];
      field = '';
    } else if (char !== '\r') {
      field += char;
    }
  }

  if (field.length > 0 || row.length > 0) {
    row.push(field);
    rows.push(row);
  }

  return rows.filter((item) => item.some((cell) => cell.trim() !== ''));
}

function normalizeHeader(value: string): string {
  return value
    .replace(/^\uFEFF/, '')
    .trim()
    .toLowerCase()
    .replace(/\s+/g, '_');
}

function parseNumber(value: string): number {
  const cleaned = value.replace(/[^\d,.-]/g, '');
  if (!cleaned) {
    return Number.NaN;
  }

  const normalized = cleaned.replace(/\./g, '').replace(',', '.');
  const parsed = Number(normalized);
  return Number.isFinite(parsed) ? parsed : Number.NaN;
}

function parseBoolean(value: string): boolean {
  const normalized = value.trim().toLowerCase();
  if (['false', '0', 'no', 'tidak'].includes(normalized)) {
    return false;
  }

  return true;
}

function parseChannels(value: string): ProductChannel[] {
  const raw = value
    .split(/[|/]/)
    .map((item) => item.trim().toUpperCase())
    .filter(Boolean);

  if (raw.length === 0) {
    return [...PRODUCT_CHANNELS];
  }

  const invalid = raw.filter((item) => !(PRODUCT_CHANNELS as readonly string[]).includes(item));

  if (invalid.length > 0) {
    throw new Error(`Kanal tidak dikenal: ${invalid.join(', ')}.`);
  }

  return raw as ProductChannel[];
}

function parseRecipe(
  value: string,
  ingredients: Map<string, IngredientDto>,
): Array<{ ingredientId: string; quantity: number }> {
  if (!value.trim()) {
    return [];
  }

  const rows = value
    .split(';')
    .map((item) => item.trim())
    .filter(Boolean);
  const seen = new Set<string>();
  const items: Array<{ ingredientId: string; quantity: number }> = [];

  for (const row of rows) {
    const separator = row.indexOf('=');
    if (separator < 0) {
      throw new Error(`Format resep tidak valid: "${row}". Gunakan Nama Bahan=Qty.`);
    }

    const name = row.slice(0, separator).trim();
    const quantity = parseNumber(row.slice(separator + 1));

    if (!name || !(quantity > 0)) {
      throw new Error(`Resep tidak valid: "${row}".`);
    }

    const ingredient = ingredients.get(name.toLowerCase());
    if (!ingredient) {
      throw new Error(`Bahan "${name}" tidak ditemukan.`);
    }
    if (seen.has(ingredient.id)) {
      throw new Error(`Bahan "${name}" muncul lebih dari sekali.`);
    }

    seen.add(ingredient.id);
    items.push({ ingredientId: ingredient.id, quantity });
  }

  return items;
}

export function ProductCsvCard() {
  const queryClient = useQueryClient();
  const { toast } = useToast();
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState<'export' | 'import' | 'template' | null>(null);
  const [result, setResult] = useState<ImportResult | null>(null);
  const [message, setMessage] = useState('');

  function invalidate() {
    void queryClient.invalidateQueries({ queryKey: ['products'] });
    void queryClient.invalidateQueries({ queryKey: ['categories'] });
    void queryClient.invalidateQueries({ queryKey: ['ingredients'] });
    void queryClient.invalidateQueries({ queryKey: ['dashboard'] });
  }

  async function exportProducts() {
    setBusy('export');
    setMessage('');

    try {
      const products = await fetchAll<ProductDto>('/products', '&includeInactive=true');

      const rows: string[][] = [HEADERS.slice(), ...products.map(productRow)];

      downloadCsv(`produk-hpp-resep-${new Date().toISOString().slice(0, 10)}.csv`, buildCsv(rows));
      toast('CSV produk berhasil diekspor.', 'success');
    } catch (error) {
      const nextMessage = getApiErrorMessage(error);
      setMessage(nextMessage);
      toast(nextMessage, 'error');
    } finally {
      setBusy(null);
    }
  }

  async function downloadTemplate() {
    setBusy('template');
    setMessage('');
    try {
      const [products, ingredients] = await Promise.all([
        fetchAll<ProductDto>('/products'),
        fetchAll<IngredientDto>('/ingredients'),
      ]);
      downloadCsv('template-produk-hpp-resep.csv', buildCsv([HEADERS.slice(), templateRow(products, ingredients)]));
      toast('Template CSV diunduh.', 'success');
    } catch (error) {
      const nextMessage = getApiErrorMessage(error);
      setMessage(nextMessage);
      toast(nextMessage, 'error');
    } finally {
      setBusy(null);
    }
  }

  async function importFile(file: File) {
    setBusy('import');
    setMessage('');
    setResult(null);

    try {
      const text = await file.text();
      const rows = parseCsv(text);
      if (rows.length < 2) {
        throw new Error('CSV harus memiliki header dan minimal satu baris data.');
      }

      const headerRow = rows[0] ?? [];
      const headerIndex = new Map<string, number>();
      headerRow.forEach((header, index) => {
        headerIndex.set(normalizeHeader(header), index);
      });

      for (const required of ['product_name', 'category', 'price']) {
        if (!headerIndex.has(required)) {
          throw new Error(`Kolom ${required} wajib ada di header CSV.`);
        }
      }

      const get = (row: string[], key: string): string => {
        const index = headerIndex.get(key);
        return index === undefined ? '' : (row[index] ?? '').trim();
      };

      const [products, categories, ingredients] = await Promise.all([
        fetchAll<ProductDto>('/products', '&includeInactive=true'),
        fetchAll<CategoryDto>('/categories'),
        fetchAll<IngredientDto>('/ingredients', '&active=true'),
      ]);

      const productMap = new Map(products.map((product) => [product.name.toLowerCase(), product]));
      const categoryMap = new Map(
        categories.map((category) => [category.name.toLowerCase(), category]),
      );
      const ingredientMap = new Map(
        ingredients.map((ingredient) => [ingredient.name.toLowerCase(), ingredient]),
      );

      const errors: ImportError[] = [];
      let success = 0;

      for (let index = 1; index < rows.length; index += 1) {
        const row = rows[index] ?? [];
        const rowNumber = index + 1;
        const productName = get(row, 'product_name');
        const displayName = productName || '(tanpa nama)';

        try {
          if (!productName) {
            throw new Error('Kolom product_name wajib diisi.');
          }

          const categoryName = get(row, 'category');
          if (!categoryName) {
            throw new Error('Kolom category wajib diisi.');
          }

          const price = parseNumber(get(row, 'price'));
          if (!(price > 0)) {
            throw new Error('Harga harus berupa angka lebih dari 0.');
          }

          const isTracked = parseBoolean(get(row, 'is_tracked'));
          const channels = parseChannels(get(row, 'channels'));
          const recipe = isTracked ? parseRecipe(get(row, 'recipe'), ingredientMap) : [];

          if (isTracked && recipe.length === 0) {
            throw new Error('Recipe wajib diisi untuk produk yang dilacak stok.');
          }

          let category = categoryMap.get(categoryName.toLowerCase());
          if (!category) {
            category = await apiFetch<CategoryDto>('/categories', {
              method: 'POST',
              body: { name: categoryName, sortOrder: 0 },
            });
            categoryMap.set(categoryName.toLowerCase(), category);
          }

          const existing = productMap.get(productName.toLowerCase());
          let saved: ProductDto;

          if (existing) {
            await apiFetch<ProductDto>(`/products/${existing.id}`, {
              method: 'PATCH',
              body: {
                name: productName,
                description: get(row, 'description'),
                categoryId: category.id,
                price,
                imageUrl: get(row, 'image_url'),
                isTracked,
                isActive: true,
              },
            });

            await apiFetch<ProductDto>(`/products/${existing.id}/recipe`, {
              method: 'PUT',
              body: { isTracked, items: recipe },
            });

            saved = await apiFetch<ProductDto>(`/products/${existing.id}/channels`, {
              method: 'PATCH',
              body: { channels },
            });
          } else {
            saved = await apiFetch<ProductDto>('/products', {
              method: 'POST',
              body: {
                name: productName,
                description: get(row, 'description'),
                categoryId: category.id,
                price,
                imageUrl: get(row, 'image_url'),
                isTracked,
                publishedChannels: channels,
                recipe,
              },
            });
          }

          productMap.set(productName.toLowerCase(), saved);
          success += 1;
        } catch (error) {
          errors.push({
            row: rowNumber,
            product: displayName,
            message: getApiErrorMessage(error),
          });
        }
      }

      setResult({ success, errors });
      invalidate();

      if (errors.length === 0) {
        toast(`${success} produk berhasil diimpor.`, 'success');
      } else if (success > 0) {
        toast(`${success} produk diimpor, ${errors.length} baris gagal.`, 'error');
      } else {
        toast('Import gagal. Periksa format CSV.', 'error');
      }
    } catch (error) {
      const nextMessage = getApiErrorMessage(error);
      setMessage(nextMessage);
      toast(nextMessage, 'error');
    } finally {
      setBusy(null);
    }
  }

  return (
    <SectionCard
      title="Import / Export CSV Produk & HPP"
      description="Satu baris CSV mewakili satu produk lengkap dengan resepnya."
      action={<Badge tone="muted">CSV</Badge>}
    >
      <div className="flex flex-wrap gap-2">
        <Button
          size="sm"
          variant="dark"
          onClick={() => void exportProducts()}
          disabled={busy !== null}
        >
          Export CSV
        </Button>
        <Button size="sm" onClick={() => void downloadTemplate()} disabled={busy !== null}>
          Unduh template
        </Button>
        <Button size="sm" onClick={() => fileInputRef.current?.click()} disabled={busy !== null}>
          Import CSV
        </Button>
        <input
          ref={fileInputRef}
          type="file"
          accept=".csv,text/csv"
          className="hidden"
          onChange={(event) => {
            const file = event.target.files?.[0];
            event.target.value = '';
            if (file) {
              void importFile(file);
            }
          }}
        />
      </div>

      <div className="mt-3 rounded-lg border border-line bg-soft p-3 text-[10px] leading-relaxed text-muted">
        <b className="text-ink">Format kolom:</b> product_name, description, category, price,
        image_url, is_tracked, channels, recipe, hpp, margin_percent, capacity, stock_status.
        <br />
        <b className="text-ink">Channels:</b> POS|QR|WEB.
        <br />
        <b className="text-ink">Recipe:</b> Nama Bahan=Qty; Nama Bahan=Qty.
        <br />
        Kolom hpp, margin_percent, capacity, dan stock_status hanya untuk export dan diabaikan saat
        import.
      </div>

      {busy === 'import' && <p className="mt-2 text-[10px] text-muted">Mengimpor data...</p>}
      {message && <p className="mt-2 text-[10px] text-out">{message}</p>}

      {result && (
        <div className="mt-3 rounded-lg border border-line p-3">
          <div className="flex flex-wrap items-center gap-2">
            <Badge tone="ok">{result.success} berhasil</Badge>
            {result.errors.length > 0 && <Badge tone="out">{result.errors.length} gagal</Badge>}
          </div>

          {result.errors.length > 0 && (
            <div className="mt-2 space-y-1">
              {result.errors.slice(0, 8).map((error) => (
                <p key={`${error.row}-${error.product}`} className="text-[10px] text-out">
                  Baris {error.row} · {error.product}: {error.message}
                </p>
              ))}
              {result.errors.length > 8 && (
                <p className="text-[10px] text-muted">
                  Dan {result.errors.length - 8} error lainnya.
                </p>
              )}
            </div>
          )}
        </div>
      )}
    </SectionCard>
  );
}
