import type { ProductImportBasicResult } from '@pos/shared';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { ToastProvider } from '@pos/ui';

const apiFetch = vi.hoisted(() => vi.fn());

vi.mock('@/lib/api', async () => {
  const original = (await vi.importActual('@/lib/api')) as Record<string, unknown>;
  return { ...original, apiFetch: (...args: unknown[]) => apiFetch(...args) };
});

import { BASIC_CSV_HEADERS, ProductCsvBasicCard } from './product-csv-basic-card';

const FILE_TEXT = `${BASIC_CSV_HEADERS.join(';')}\nKopi;Minuman;10000;;5;;`;

function response(overrides: Partial<ProductImportBasicResult> = {}): ProductImportBasicResult {
  return {
    summary: { newMenus: 0, updatedMenus: 1, unchangedMenus: 0, skippedMenus: 0, stockChanges: 0, hppChanges: 0, newMenusOutOfStock: 0, removedMenus: 2 },
    menus: [{ name: 'Kopi', action: 'UPDATE', rows: [2], price: { old: 9000, new: 10000 }, costPrice: null, stockQty: null }],
    issues: [],
    removedNames: ['Susu', 'Teh'],
    ...overrides,
  };
}

function renderCard() {
  return render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <ToastProvider>
        <ProductCsvBasicCard />
      </ToastProvider>
    </QueryClientProvider>,
  );
}

function pick(container: HTMLElement) {
  const file = new File([FILE_TEXT], 'menu.csv', { type: 'text/csv', lastModified: 1_700_000_000_000 });
  Object.defineProperty(file, 'text', { value: () => Promise.resolve(FILE_TEXT) });
  fireEvent.change(container.querySelector('input[type=file]')!, { target: { files: [file] } });
}

describe('Impor CSV: Ganti seluruh menu', () => {
  beforeEach(() => {
    URL.createObjectURL = vi.fn(() => 'blob:x');
    URL.revokeObjectURL = vi.fn();
  });
  afterEach(() => {
    cleanup();
    apiFetch.mockReset();
  });

  it('mati secara bawaan: permintaan tanpa replaceAll dan tanpa peringatan hapus', async () => {
    apiFetch.mockResolvedValue(response({ summary: { ...response().summary, removedMenus: undefined }, removedNames: undefined }));
    const { container } = renderCard();
    expect(screen.getByLabelText('Ganti seluruh menu')).not.toBeChecked();
    pick(container);
    await screen.findByText('Periksa dulu');
    expect(apiFetch.mock.calls[0]![1].body).not.toHaveProperty('replaceAll');
    expect(screen.queryByText(/dihapus permanen dan tidak bisa dikembalikan/)).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Simpan' })).toBeEnabled();
  });

  it('aktif: daftar menu yang hilang tampil, Simpan terkunci sampai dikonfirmasi, lalu kirim replaceAll dan tampilkan hasil', async () => {
    apiFetch.mockImplementation((path: string) =>
      Promise.resolve(path === '/products/import' ? response({ saved: { menus: 1, failed: [], removed: 2 } }) : response()),
    );
    const { container } = renderCard();
    fireEvent.click(screen.getByLabelText('Ganti seluruh menu'));
    pick(container);

    expect(await screen.findByText(/2 menu akan dihapus permanen dan tidak bisa dikembalikan/)).toBeInTheDocument();
    expect(screen.getByRole('list', { name: 'Menu yang akan dihapus' })).toHaveTextContent('SusuTeh');
    expect(apiFetch.mock.calls[0]![1].body).toMatchObject({ replaceAll: true });
    const save = screen.getByRole('button', { name: 'Simpan dan hapus 2 menu permanen' });
    expect(save).toBeDisabled();

    fireEvent.click(screen.getByLabelText('Saya mengerti menu ini dihapus permanen'));
    expect(save).toBeEnabled();
    fireEvent.click(save);
    await waitFor(() => expect(apiFetch).toHaveBeenCalledWith('/products/import', expect.objectContaining({ method: 'POST', body: expect.objectContaining({ replaceAll: true }) })));
    expect(await screen.findByText('2 menu lama dihapus permanen.')).toBeInTheDocument();
  });

  it('mengaktifkan setelah berkas dipilih memeriksa ulang; berkas bergalat mengunci Simpan tanpa peringatan hapus', async () => {
    apiFetch.mockResolvedValueOnce(response({ summary: { ...response().summary, removedMenus: undefined }, removedNames: undefined }));
    const { container } = renderCard();
    pick(container);
    await screen.findByText('Periksa dulu');

    apiFetch.mockResolvedValueOnce(
      response({
        summary: { ...response().summary, removedMenus: 0, skippedMenus: 1 },
        issues: [{ row: 0, menuName: '', level: 'ERROR', message: 'Ganti seluruh menu tidak dijalankan selama berkas masih punya galat. Perbaiki galat lalu periksa lagi.' }],
        removedNames: [],
      }),
    );
    fireEvent.click(screen.getByLabelText('Ganti seluruh menu'));
    await waitFor(() => expect(apiFetch).toHaveBeenCalledTimes(2));
    expect(apiFetch.mock.calls[1]![1].body).toMatchObject({ replaceAll: true });
    expect(await screen.findByText(/Ganti seluruh menu tidak dijalankan/)).toBeInTheDocument();
    expect(screen.queryByText(/akan dihapus permanen dan tidak bisa dikembalikan/)).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: /^Simpan/ })).toBeDisabled();
  });
});
