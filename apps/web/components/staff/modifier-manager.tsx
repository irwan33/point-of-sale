'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { MAX_MONEY_VALUE, formatIDR } from '@pos/shared';
import {
  Badge,
  Button,
  EmptyState,
  ErrorState,
  Field,
  Input,
  LoadingState,
  Modal,
  useToast,
} from '@pos/ui';
import { useState } from 'react';

import { useAuth } from '@/components/providers/auth-provider';
import { apiFetch, apiFetchResult, getApiErrorMessage } from '@/lib/api';
import { queryKeys } from '@/lib/query-keys';
import type { ModifierDto, ProductDto } from '@/lib/types';

const TAP = 'min-h-[44px] md:min-h-0';
const PRICE_HINT = 'Harga baru hanya berlaku untuk pesanan berikutnya.';

/** Harga Rupiah bulat >= 0. Titik hanya sebagai pemisah ribuan: "12.500" -> 12500; "12.5", "12,5", "-1" ditolak. */
export function parseRupiah(input: string): { value: number } | { error: string } {
  const text = input.trim();
  if (text === '') return { error: 'Harga wajib diisi. Isi 0 bila gratis.' };
  if (!/^(\d+|\d{1,3}(\.\d{3})+)$/.test(text)) {
    return { error: 'Harga harus Rupiah bulat tanpa koma, desimal, atau minus. Contoh: 12.500' };
  }
  const value = Number(text.replaceAll('.', ''));
  if (value > MAX_MONEY_VALUE) return { error: 'Harga terlalu besar.' };
  return { value };
}

async function fetchAllPages<T>(path: string): Promise<T[]> {
  const items: T[] = [];
  for (let page = 1; ; page += 1) {
    const { data, meta } = await apiFetchResult<T[]>(`${path}${path.includes('?') ? '&' : '?'}page=${page}&limit=100`);
    items.push(...data);
    if (!meta || page >= meta.totalPages) return items;
  }
}

type View =
  | { kind: 'list' }
  | { kind: 'form'; modifier: ModifierDto | null }
  | { kind: 'attach'; modifier: ModifierDto };

type AttachStatus = 'saving' | 'ok' | { error: string };

export function ModifierManager({ open, onClose }: { open: boolean; onClose: () => void }) {
  const queryClient = useQueryClient();
  const { toast } = useToast();
  const { staff } = useAuth();
  const tenantId = staff?.tenantId ?? '';

  const [view, setView] = useState<View>({ kind: 'list' });
  const [name, setName] = useState('');
  const [price, setPrice] = useState('');
  const [formError, setFormError] = useState<{ name?: string; price?: string; server?: string }>({});
  const [search, setSearch] = useState('');
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [attachStatus, setAttachStatus] = useState<Record<string, AttachStatus>>({});
  const [attaching, setAttaching] = useState(false);

  // Kunci memuat tenantId agar cache tenant lain tidak pernah tampil.
  const modifiersQuery = useQuery({
    queryKey: [...queryKeys.modifiers, tenantId],
    queryFn: () => fetchAllPages<ModifierDto>('/modifiers'),
    enabled: open && Boolean(tenantId),
  });
  const productsQuery = useQuery({
    queryKey: [...queryKeys.products('modifier-manager'), tenantId],
    queryFn: () => fetchAllPages<ProductDto>('/products'),
    enabled: open && Boolean(tenantId),
  });

  const modifiers = [...(modifiersQuery.data ?? [])].sort((a, b) => a.name.localeCompare(b.name, 'id'));
  const products = [...(productsQuery.data ?? [])]
    .filter((product) => product.isActive)
    .sort((a, b) => a.name.localeCompare(b.name, 'id'));

  function refresh() {
    void queryClient.invalidateQueries({ queryKey: queryKeys.modifiers });
    void queryClient.invalidateQueries({ queryKey: ['products'] });
  }

  function close() {
    if (attaching) return;
    setView({ kind: 'list' });
    onClose();
  }

  function openForm(modifier: ModifierDto | null) {
    setName(modifier?.name ?? '');
    setPrice(modifier ? String(modifier.price) : '');
    setFormError({});
    setView({ kind: 'form', modifier });
  }

  function openAttach(modifier: ModifierDto) {
    setSearch('');
    setAttachStatus({});
    setSelected(
      new Set(products.filter((p) => p.modifiers.some((m) => m.id === modifier.id)).map((p) => p.id)),
    );
    setView({ kind: 'attach', modifier });
  }

  const saveMutation = useMutation({
    mutationFn: (payload: { id: string | null; name: string; price: number }) =>
      payload.id
        ? // Tanpa `effects`: efek bahan yang ada tetap tersimpan.
          apiFetch<ModifierDto>(`/modifiers/${payload.id}`, {
            method: 'PATCH',
            body: { name: payload.name, price: payload.price },
          })
        : apiFetch<ModifierDto>('/modifiers', {
            method: 'POST',
            body: { name: payload.name, price: payload.price, isActive: true },
          }),
    onSuccess: (_data, payload) => {
      toast(payload.id ? 'Tambahan diperbarui.' : 'Tambahan dibuat.', 'success');
      refresh();
      setView({ kind: 'list' });
    },
    onError: (error) => setFormError({ server: getApiErrorMessage(error) }),
  });

  const activeMutation = useMutation({
    mutationFn: (payload: { id: string; active: boolean }) =>
      payload.active
        ? apiFetch(`/modifiers/${payload.id}`, { method: 'PATCH', body: { isActive: true } })
        : apiFetch(`/modifiers/${payload.id}`, { method: 'DELETE' }),
    onSuccess: (_data, payload) => {
      toast(payload.active ? 'Tambahan diaktifkan lagi.' : 'Tambahan dinonaktifkan.', 'success');
      refresh();
    },
    onError: (error) => toast(getApiErrorMessage(error), 'error'),
  });

  function submitForm(modifier: ModifierDto | null) {
    const trimmed = name.trim();
    const parsed = parseRupiah(price);
    const errors = {
      ...(trimmed === '' ? { name: 'Nama tambahan wajib diisi.' } : {}),
      ...(trimmed.length > 60 ? { name: 'Nama tambahan maksimal 60 karakter.' } : {}),
      ...('error' in parsed ? { price: parsed.error } : {}),
    };
    setFormError(errors);
    if (Object.keys(errors).length > 0 || 'error' in parsed) return;
    saveMutation.mutate({ id: modifier?.id ?? null, name: trimmed, price: parsed.value });
  }

  async function saveAttach(modifier: ModifierDto) {
    const changed = products.filter(
      (p) => p.modifiers.some((m) => m.id === modifier.id) !== selected.has(p.id),
    );
    if (changed.length === 0) {
      setView({ kind: 'list' });
      return;
    }
    setAttaching(true);
    setAttachStatus(Object.fromEntries(changed.map((p) => [p.id, 'saving' as const])));
    let failed = 0;
    for (const product of changed) {
      const others = product.modifiers.map((m) => m.id).filter((id) => id !== modifier.id);
      const modifierIds = selected.has(product.id) ? [...others, modifier.id] : others;
      try {
        await apiFetch(`/products/${product.id}/modifiers`, { method: 'PUT', body: { modifierIds } });
        setAttachStatus((current) => ({ ...current, [product.id]: 'ok' }));
      } catch (error) {
        failed += 1;
        setAttachStatus((current) => ({ ...current, [product.id]: { error: getApiErrorMessage(error) } }));
      }
    }
    setAttaching(false);
    refresh();
    if (failed === 0) {
      toast(`Pemasangan tersimpan di ${changed.length} produk.`, 'success');
      setView({ kind: 'list' });
    } else {
      toast(`${failed} produk gagal disimpan. Periksa lalu simpan lagi.`, 'error');
    }
  }

  const listView = (
    <div className="space-y-2">
      {modifiersQuery.isLoading && <LoadingState label="Memuat tambahan..." />}
      {modifiersQuery.isError && (
        <ErrorState
          description={getApiErrorMessage(modifiersQuery.error)}
          action={
            <Button size="sm" className={TAP} onClick={() => void modifiersQuery.refetch()}>
              Coba lagi
            </Button>
          }
        />
      )}
      {modifiersQuery.isSuccess && modifiers.length === 0 && (
        <EmptyState title="Belum ada tambahan" description="Contoh: Extra keju, Sambal, Less sugar." />
      )}
      {modifiers.length > 0 && (
        <ul className="divide-y divide-line" aria-label="Daftar tambahan">
          {modifiers.map((modifier) => (
            <li key={modifier.id} className="flex flex-wrap items-center gap-2 py-2">
              <div className="min-w-0 flex-1">
                <p className="text-[12px] font-semibold text-ink">
                  {modifier.name}{' '}
                  {!modifier.isActive && <Badge tone="muted">Nonaktif</Badge>}
                </p>
                <p className="text-[11px] text-muted">{formatIDR(modifier.price)}</p>
              </div>
              <Button size="sm" className={TAP} aria-label={`Ubah ${modifier.name}`} onClick={() => openForm(modifier)}>
                Ubah
              </Button>
              <Button
                size="sm"
                className={TAP}
                aria-label={`Pasang ${modifier.name} ke produk`}
                onClick={() => openAttach(modifier)}
                disabled={!productsQuery.isSuccess}
              >
                Pasang ke produk
              </Button>
              <Button
                size="sm"
                variant={modifier.isActive ? 'danger' : 'soft'}
                className={TAP}
                aria-label={`${modifier.isActive ? 'Nonaktifkan' : 'Aktifkan lagi'} ${modifier.name}`}
                disabled={activeMutation.isPending}
                onClick={() => activeMutation.mutate({ id: modifier.id, active: !modifier.isActive })}
              >
                {modifier.isActive ? 'Nonaktifkan' : 'Aktifkan lagi'}
              </Button>
            </li>
          ))}
        </ul>
      )}
      {productsQuery.isError && (
        <p className="text-[11px] text-out" role="alert">
          Daftar produk gagal dimuat: {getApiErrorMessage(productsQuery.error)}
        </p>
      )}
    </div>
  );

  let body = listView;
  let footer = (
    <>
      <Button variant="ghost" className={`flex-1 ${TAP}`} onClick={close}>
        Tutup
      </Button>
      <Button variant="dark" className={`flex-1 ${TAP}`} onClick={() => openForm(null)}>
        + Tambahan baru
      </Button>
    </>
  );

  if (view.kind === 'form') {
    const modifier = view.modifier;
    body = (
      <form
        className="space-y-2"
        noValidate
        onSubmit={(event) => {
          event.preventDefault();
          submitForm(modifier);
        }}
      >
        <Field label="Nama tambahan" error={formError.name}>
          <Input value={name} maxLength={60} onChange={(e) => setName(e.target.value)} placeholder="Contoh: Extra keju" />
        </Field>
        <Field label="Harga (Rp)" hint={PRICE_HINT} error={formError.price}>
          <Input value={price} inputMode="numeric" onChange={(e) => setPrice(e.target.value)} placeholder="Contoh: 5.000 atau 0" />
        </Field>
        {formError.price && <p className="text-[10px] text-faint">{PRICE_HINT}</p>}
        {formError.server && (
          <p className="text-[11px] text-out" role="alert">
            {formError.server}
          </p>
        )}
        <button type="submit" hidden aria-hidden tabIndex={-1} />
      </form>
    );
    footer = (
      <>
        <Button variant="ghost" className={`flex-1 ${TAP}`} onClick={() => setView({ kind: 'list' })}>
          Batal
        </Button>
        <Button
          variant="dark"
          className={`flex-1 ${TAP}`}
          disabled={saveMutation.isPending}
          onClick={() => submitForm(modifier)}
        >
          {saveMutation.isPending ? 'Menyimpan...' : 'Simpan tambahan'}
        </Button>
      </>
    );
  }

  if (view.kind === 'attach') {
    const modifier = view.modifier;
    const keyword = search.trim().toLowerCase();
    const visible = products.filter((p) => p.name.toLowerCase().includes(keyword));
    body = (
      <div className="space-y-2">
        <Field label="Cari produk">
          <Input type="search" value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Nama produk" />
        </Field>
        <p className="text-[11px] text-muted">
          {selected.size} produk memakai {modifier.name}. {PRICE_HINT}
        </p>
        {products.length === 0 && <EmptyState title="Belum ada produk aktif" />}
        {products.length > 0 && visible.length === 0 && (
          <p className="text-[11px] text-muted">Tidak ada produk yang cocok.</p>
        )}
        <ul className="max-h-[50vh] divide-y divide-line overflow-y-auto" aria-label="Produk">
          {visible.map((product) => {
            const status = attachStatus[product.id];
            return (
              <li key={product.id}>
                <label className="flex min-h-[44px] cursor-pointer items-center gap-3 py-1 text-[12px] text-ink">
                  <input
                    type="checkbox"
                    className="h-5 w-5"
                    checked={selected.has(product.id)}
                    disabled={attaching}
                    onChange={(e) => {
                      const next = new Set(selected);
                      if (e.target.checked) next.add(product.id);
                      else next.delete(product.id);
                      setSelected(next);
                    }}
                  />
                  <span className="flex-1">{product.name}</span>
                  {status === 'saving' && <span className="text-[10px] text-muted">Menyimpan...</span>}
                  {status === 'ok' && <span className="text-[10px] text-ok">Tersimpan</span>}
                </label>
                {typeof status === 'object' && (
                  <p className="pb-1 text-[10px] text-out" role="alert">
                    {product.name}: {status.error}
                  </p>
                )}
              </li>
            );
          })}
        </ul>
      </div>
    );
    footer = (
      <>
        <Button
          variant="ghost"
          className={`flex-1 ${TAP}`}
          disabled={attaching}
          onClick={() => setView({ kind: 'list' })}
        >
          Batal
        </Button>
        <Button variant="dark" className={`flex-1 ${TAP}`} disabled={attaching} onClick={() => void saveAttach(modifier)}>
          {attaching ? 'Menyimpan...' : 'Simpan pemasangan'}
        </Button>
      </>
    );
  }

  const title =
    view.kind === 'form'
      ? view.modifier
        ? 'Ubah tambahan'
        : 'Tambahan baru'
      : view.kind === 'attach'
        ? `Pasang ${view.modifier.name} ke produk`
        : 'Pilihan menu';

  return (
    <Modal
      open={open}
      onClose={close}
      title={title}
      description={view.kind === 'list' ? 'Tambahan berbayar atau gratis yang bisa dipilih pelanggan, misalnya Extra keju.' : undefined}
      size="lg"
      footer={footer}
    >
      {body}
    </Modal>
  );
}
