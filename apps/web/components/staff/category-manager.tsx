'use client';

import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Button, ErrorState, Input, LoadingState, Modal, useToast } from '@pos/ui';
import { useEffect, useRef, useState } from 'react';

import { ApiError, apiFetch } from '@/lib/api';
import { productInCategoryId } from '@/lib/product-category';
import type { CategoryDto, ProductDto } from '@/lib/types';

const MAX_NAME = 40;
const touch = 'h-11 sm:h-[30px]';
const focusOnMount = (element: HTMLElement | null) => element?.focus();

interface CategoryCounts {
  total: number;
  active: number;
  inactive: number;
}

function isCounts(value: unknown): value is CategoryCounts {
  const v = value as CategoryCounts | null;
  return Boolean(v) && typeof v?.total === 'number' && typeof v?.active === 'number' && typeof v?.inactive === 'number';
}

export function blockedText(counts: { total: number; active?: number; inactive?: number }): string {
  const { total, active, inactive } = counts;
  if (active === undefined || inactive === undefined) return `Masih ada ${total} menu di kategori ini.`;
  if (inactive === 0) return `Masih ada ${total} menu di kategori ini, semuanya aktif.`;
  if (active === 0) {
    return `Masih ada ${inactive} menu nonaktif di kategori ini. Menu nonaktif tetap dihitung; hapus permanen atau pindahkan dulu lewat filter Nonaktif.`;
  }
  return `Masih ada ${total} menu di kategori ini: ${active} aktif dan ${inactive} nonaktif. Pindahkan menunya ke kategori lain, atau hapus menunya, lalu coba lagi.`;
}

interface Props {
  open: boolean;
  onClose: () => void;
  categories: CategoryDto[];
  loading: boolean;
  failed: boolean;
  onReload: () => void;
  /** Daftar produk yang sudah dimuat halaman (termasuk nonaktif); null bila belum ada. */
  products: ProductDto[] | null;
  onCreate: () => void;
  onShowProducts: (categoryId: string, status: 'ACTIVE' | 'INACTIVE') => void;
}

/** P-013 Kelola kategori: urutan naik/turun, ganti nama, hapus kategori kosong. Tiap ketukan langsung tersimpan. */
export function CategoryManager({ open, onClose, categories, loading, failed, onReload, products, onCreate, onShowProducts }: Props) {
  const queryClient = useQueryClient();
  const { toast } = useToast();
  const [localIds, setLocalIds] = useState<string[] | null>(null);
  const [orderError, setOrderError] = useState<string[] | null>(null);
  const [renameId, setRenameId] = useState<string | null>(null);
  const [renameValue, setRenameValue] = useState('');
  const [renameError, setRenameError] = useState('');
  const [confirmDelete, setConfirmDelete] = useState<CategoryDto | null>(null);
  const [blocked, setBlocked] = useState<{ category: CategoryDto; counts: { total: number; active?: number; inactive?: number } } | null>(null);
  const [deleteError, setDeleteError] = useState('');
  const [status, setStatus] = useState<'idle' | 'saving' | 'saved'>('idle');
  const inflight = useRef(0);
  // PUT diantrekan berurutan: klik panah beruntun tidak boleh menimpa urutan lebih baru dengan yang lebih lama.
  const chain = useRef<Promise<unknown>>(Promise.resolve());
  const [focusKey, setFocusKey] = useState<string | null>(null);

  useEffect(() => {
    if (focusKey) document.querySelector<HTMLElement>(`[data-move="${focusKey}"]`)?.focus();
  }, [focusKey, localIds]);

  useEffect(() => {
    if (!open) {
      setRenameId(null);
      setOrderError(null);
      setLocalIds(null);
    }
  }, [open]);

  const byId = new Map(categories.map((category) => [category.id, category]));
  const shownIds = localIds ?? categories.map((category) => category.id);
  const shown = shownIds.map((id) => byId.get(id)).filter((category): category is CategoryDto => Boolean(category));

  function countsFromProducts(category: CategoryDto) {
    if (!products) return { total: category.productCount };
    const own = products.filter((product) => productInCategoryId(product, category.id));
    const active = own.filter((product) => product.isActive).length;
    return { total: category.productCount, active, inactive: own.length - active };
  }

  const reorderMutation = useMutation({
    mutationFn: (ids: string[]) => {
      const run = chain.current.then(() => apiFetch('/categories/order', { method: 'PUT', body: { ids } }));
      chain.current = run.catch(() => undefined);
      return run;
    },
    onSuccess: async () => {
      inflight.current -= 1;
      if (inflight.current > 0) return;
      setOrderError(null);
      await queryClient.invalidateQueries({ queryKey: ['categories'] });
      if (inflight.current === 0) {
        setLocalIds(null);
        setStatus('saved');
      }
    },
    onError: (_error, ids) => {
      inflight.current -= 1;
      if (inflight.current > 0) return;
      setStatus('idle');
      setLocalIds(null);
      setOrderError(ids);
    },
  });

  function move(index: number, delta: -1 | 1) {
    const ids = [...shownIds];
    const target = index + delta;
    if (target < 0 || target >= ids.length) return;
    [ids[index], ids[target]] = [ids[target]!, ids[index]!];
    setOrderError(null);
    setLocalIds(ids);
    setStatus('saving');
    setFocusKey(`${ids[target]}-${delta}`);
    inflight.current += 1;
    reorderMutation.mutate(ids);
  }

  function validateName(value: string): string {
    const name = value.trim();
    if (!name) return 'Nama kategori wajib diisi.';
    if (name.length > MAX_NAME) return 'Paling banyak 40 huruf.';
    return '';
  }

  const renameMutation = useMutation({
    mutationFn: (payload: { id: string; name: string }) =>
      apiFetch<CategoryDto>(`/categories/${payload.id}`, { method: 'PATCH', body: { name: payload.name } }),
    onSuccess: () => {
      toast('Nama kategori diganti.', 'success');
      setRenameId(null);
      void queryClient.invalidateQueries({ queryKey: ['categories'] });
      void queryClient.invalidateQueries({ queryKey: ['products'] });
    },
    onError: (error) => {
      setRenameError(
        error instanceof ApiError && error.status === 409
          ? 'Sudah ada kategori bernama ini. Pakai nama lain.'
          : 'Nama belum tersimpan. Periksa internet, lalu coba lagi.',
      );
    },
  });

  function saveRename() {
    const problem = validateName(renameValue);
    setRenameError(problem);
    if (!problem && renameId) renameMutation.mutate({ id: renameId, name: renameValue.trim() });
  }

  const deleteMutation = useMutation({
    mutationFn: (category: CategoryDto) => apiFetch(`/categories/${category.id}`, { method: 'DELETE' }),
    onSuccess: (_data, category) => {
      toast(`Kategori ${category.name} dihapus.`, 'success');
      setConfirmDelete(null);
      void queryClient.invalidateQueries({ queryKey: ['categories'] });
    },
    onError: (error, category) => {
      if (error instanceof ApiError && error.status === 409 && isCounts(error.details)) {
        setConfirmDelete(null);
        setBlocked({ category, counts: error.details });
        void queryClient.invalidateQueries({ queryKey: ['categories'] });
        return;
      }
      setDeleteError('Kategori belum terhapus. Periksa internet, lalu coba lagi.');
    },
  });

  function askDelete(category: CategoryDto) {
    setDeleteError('');
    if (category.productCount > 0) setBlocked({ category, counts: countsFromProducts(category) });
    else setConfirmDelete(category);
  }

  return (
    <>
      <Modal
        open={open}
        onClose={onClose}
        title="Kelola kategori"
        description="Urutan di sini dipakai di kasir dan di filter produk. Kategori berlaku untuk outlet ini saja."
        size="lg"
        footer={
          <Button variant="dark" className="flex-1" onClick={onClose}>
            Selesai
          </Button>
        }
      >
        <div className="space-y-2">
          <div className="flex items-center justify-between gap-2">
            <Button size="sm" className={touch} onClick={onCreate}>
              + Kategori baru
            </Button>
            <span role="status" className="min-w-[90px] text-right text-[12px] text-muted">
              {status === 'saving' ? 'Menyimpan...' : status === 'saved' ? 'Urutan tersimpan' : ''}
            </span>
          </div>
          {orderError && (
            <div role="alert" className="flex items-center justify-between gap-2 rounded-lg bg-[#fdf3f5] p-2 text-[12px] text-out">
              <span>Urutan belum tersimpan. Periksa internet, lalu coba lagi.</span>
              <Button size="sm" className={touch} onClick={() => { setLocalIds(orderError); setOrderError(null); setStatus('saving'); inflight.current += 1; reorderMutation.mutate(orderError); }}>
                Coba lagi
              </Button>
            </div>
          )}
          {loading && <LoadingState label="Memuat kategori..." />}
          {failed && (
            <ErrorState
              description="Kategori tidak bisa dimuat. Periksa internet Anda."
              action={<Button size="sm" onClick={onReload}>Coba lagi</Button>}
            />
          )}
          {!loading && !failed && shown.length === 0 && (
            <div className="py-4 text-center text-[13px] text-muted">
              <p className="font-semibold text-ink">Belum ada kategori</p>
              <p>Buat kategori dulu, baru menu bisa ditambahkan.</p>
            </div>
          )}
          <ul className="space-y-1.5">
            {shown.map((category, index) => {
              const editing = renameId === category.id;
              return (
                <li key={category.id} className="rounded-lg border border-line bg-surface p-2">
                  {editing ? (
                    <div className="space-y-1.5">
                      <Input
                        aria-label={`Nama baru untuk ${category.name}`}
                        ref={focusOnMount}
                        value={renameValue}
                        onChange={(event) => setRenameValue(event.target.value)}
                        onKeyDown={(event) => event.key === 'Enter' && saveRename()}
                      />
                      {renameError && <p role="alert" className="text-[12px] text-out">{renameError}</p>}
                      <div className="flex gap-1.5">
                        <Button size="sm" variant="dark" className={touch} disabled={renameMutation.isPending} onClick={saveRename}>
                          {renameMutation.isPending ? 'Menyimpan...' : 'Simpan'}
                        </Button>
                        <Button size="sm" className={touch} onClick={() => setRenameId(null)}>
                          Batal
                        </Button>
                      </div>
                    </div>
                  ) : (
                    <div className="flex flex-col gap-1.5 sm:flex-row sm:items-center sm:justify-between sm:gap-3">
                      <div className="min-w-0 sm:flex-1 sm:truncate">
                        <span className="mr-1.5 text-[11px] text-muted">{index + 1}</span>
                        <span className="text-[14px] font-semibold text-ink">{category.name}</span>
                        <span className="ml-2 whitespace-nowrap text-[12px] text-muted">
                          {category.productCount > 0 ? `${category.productCount} menu` : 'Kosong'}
                        </span>
                      </div>
                      <div className="flex shrink-0 flex-wrap items-center gap-1.5 sm:flex-nowrap">
                        <Button
                          size="sm"
                          data-move={`${category.id}--1`}
                          className={`${touch} w-11 sm:w-[30px]`}
                          aria-label={index === 0 ? 'Sudah paling atas' : `Naikkan ${category.name}`}
                          disabled={index === 0}
                          onClick={() => move(index, -1)}
                        >
                          ↑
                        </Button>
                        <Button
                          size="sm"
                          className={`${touch} w-11 sm:w-[30px]`}
                          aria-label={index === shown.length - 1 ? 'Sudah paling bawah' : `Turunkan ${category.name}`}
                          data-move={`${category.id}-1`}
                          disabled={index === shown.length - 1}
                          onClick={() => move(index, 1)}
                        >
                          ↓
                        </Button>
                        <Button
                          size="sm"
                          className={touch}
                          aria-label={`Ganti nama ${category.name}`}
                          onClick={() => { setRenameId(category.id); setRenameValue(category.name); setRenameError(''); }}
                        >
                          Ganti nama
                        </Button>
                        <Button size="sm" variant="danger" className={touch} aria-label={`Hapus ${category.name}`} onClick={() => askDelete(category)}>
                          Hapus
                        </Button>
                      </div>
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
        </div>
      </Modal>

      <Modal
        open={confirmDelete !== null}
        onClose={() => !deleteMutation.isPending && setConfirmDelete(null)}
        title={`Hapus kategori ${confirmDelete?.name ?? ''}?`}
        description="Kategori ini tidak berisi menu. Setelah dihapus, kategori hilang dari daftar. Anda bisa membuatnya lagi kapan saja."
        size="sm"
        footer={
          <>
            <Button variant="ghost" className="flex-1" ref={focusOnMount} disabled={deleteMutation.isPending} onClick={() => setConfirmDelete(null)}>
              Batal
            </Button>
            <Button variant="danger" className="flex-1" disabled={deleteMutation.isPending} onClick={() => confirmDelete && deleteMutation.mutate(confirmDelete)}>
              {deleteMutation.isPending ? 'Menghapus...' : 'Ya, hapus'}
            </Button>
          </>
        }
      >
        {deleteError && <p role="alert" className="text-[12px] text-out">{deleteError}</p>}
      </Modal>

      <Modal
        open={blocked !== null}
        onClose={() => setBlocked(null)}
        title={`Kategori ${blocked?.category.name ?? ''} belum bisa dihapus`}
        size="sm"
        footer={
          <>
            <Button variant="ghost" className="flex-1" onClick={() => setBlocked(null)}>
              Mengerti
            </Button>
            <Button
              variant="dark"
              className="flex-1"
              onClick={() => {
                if (!blocked) return;
                const { active, inactive } = blocked.counts;
                onShowProducts(blocked.category.id, active === 0 && (inactive ?? 0) > 0 ? 'INACTIVE' : 'ACTIVE');
                setBlocked(null);
                onClose();
              }}
            >
              Lihat menunya
            </Button>
          </>
        }
      >
        <p className="text-[13px] text-ink">{blocked ? blockedText(blocked.counts) : ''}</p>
      </Modal>
    </>
  );
}
