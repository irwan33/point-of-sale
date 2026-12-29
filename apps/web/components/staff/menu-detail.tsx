'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  MAX_MODIFIER_GROUP_SELECT,
  describeModifierGroupRule,
  formatIDR,
  productModifierGroupCreateSchema,
  productModifierOptionCreateSchema,
  updateModifierGroupSchema,
  type ModifierGroupResponse,
  type ProductModifierGroup,
} from '@pos/shared';
import { Badge, Button, Card, EmptyState, ErrorState, Field, Input, LoadingState, PageHeader, useToast } from '@pos/ui';
import Link from 'next/link';
import { useEffect, useState, type MouseEvent, type ReactNode } from 'react';

import { ModifierPicker } from '@/components/modifier-picker';
import { useAuth } from '@/components/providers/auth-provider';
import { FeatureNotice } from '@/components/staff/feature-notice';
import { ApiError, apiFetch, apiFetchResult, getApiErrorMessage } from '@/lib/api';
import { hasFeature, useEntitlements } from '@/lib/entitlements';
import { parseRupiah, productStatusLabel, productStatusTone } from '@/lib/format';
import { unitPrice, type PickerOption } from '@/lib/modifier-picker';
import { queryKeys } from '@/lib/query-keys';
import type { ModifierDto, ProductDto } from '@/lib/types';

const TAP = 'min-h-[44px] xl:min-h-0';
const LEAVE_TEXT = 'Ada isian yang belum disimpan. Tetap keluar?';
const DRAFT_GROUP = 'grup-baru';

type Group = ModifierGroupResponse;
type Row = { key: number; name: string; price: string };
type Rule = 'one' | 'many';
type GroupDraft = { name: string; rule: Rule; min: string; max: string; rows: Row[] };
type GroupErrors = {
  name?: string;
  min?: string;
  max?: string;
  rows?: string;
  server?: string;
  row: Record<number, { name?: string; price?: string }>;
};
type OptionDraft = { name: string; price: string };
type OptionErrors = { name?: string; price?: string; server?: string };
type Panel =
  | { kind: 'none' }
  | { kind: 'group'; tab: 'new' | 'existing' }
  | { kind: 'rule'; groupId: string }
  | { kind: 'option'; groupId: string | null; modifierId?: string }
  | { kind: 'extras' };

let rowKey = 0;
const newRow = (): Row => ({ key: rowKey++, name: '', price: '0' });
const emptyDraft = (): GroupDraft => ({ name: '', rule: 'one', min: '0', max: '1', rows: [newRow()] });
const wholeNumber = (text: string) => (/^\d+$/.test(text.trim()) ? Number(text.trim()) : null);
const priceText = (price: number) => (price > 0 ? `+${formatIDR(price)}` : 'Gratis');
const priceOrZero = (text: string) => {
  const parsed = parseRupiah(text);
  return 'value' in parsed ? parsed.value : 0;
};
const names = (products: ProductDto[]) => products.map((p) => p.name).join(', ');

async function fetchAllPages<T>(path: string): Promise<T[]> {
  const items: T[] = [];
  for (let page = 1; ; page += 1) {
    const { data, meta } = await apiFetchResult<T[]>(`${path}${path.includes('?') ? '&' : '?'}page=${page}&limit=100`);
    items.push(...data);
    if (!meta || page >= meta.totalPages) return items;
  }
}

/** Aturan sah dari isian, atau null; dipakai pratinjau agar tidak menampilkan aturan yang belum valid. */
function draftRule(draft: GroupDraft): { min: number; max: number } | null {
  if (draft.rule === 'one') return { min: 1, max: 1 };
  const min = wholeNumber(draft.min);
  const max = wholeNumber(draft.max);
  if (min === null || max === null || max < 1 || max > MAX_MODIFIER_GROUP_SELECT || min > max) return null;
  return { min, max };
}

/** Validasi klien memakai skema bersama (sama dengan server); `withRows` false untuk "Ubah aturan". */
function validateGroup(draft: GroupDraft, withRows: boolean) {
  const errors: GroupErrors = { row: {} };
  const min = draft.rule === 'one' ? 1 : wholeNumber(draft.min);
  const max = draft.rule === 'one' ? 1 : wholeNumber(draft.max);
  if (min === null) errors.min = 'Paling sedikit harus angka bulat, 0 atau lebih.';
  if (max === null || max < 1 || max > MAX_MODIFIER_GROUP_SELECT) {
    errors.max = `Paling banyak harus angka bulat 1 sampai ${MAX_MODIFIER_GROUP_SELECT}.`;
  }
  const options = draft.rows.map((row, index) => {
    const price = parseRupiah(row.price);
    if ('error' in price) errors.row[index] = { price: price.error };
    return { name: row.name, price: 'value' in price ? price.value : 0 };
  });
  const base = { name: draft.name, minSelect: min ?? 0, maxSelect: max ?? 1 };
  const result = withRows
    ? productModifierGroupCreateSchema.safeParse({ ...base, options })
    : updateModifierGroupSchema.safeParse(base);
  for (const issue of result.success ? [] : result.error.issues) {
    const [field, index, sub] = issue.path;
    if (field === 'name') errors.name ??= issue.message;
    else if (field === 'minSelect') errors.min ??= issue.message;
    else if (field === 'maxSelect') errors.max ??= issue.message;
    else if (field === 'options' && typeof index === 'number' && sub === 'name') {
      errors.row[index] = { ...errors.row[index], name: errors.row[index]?.name ?? issue.message };
    } else if (field === 'options') errors.rows ??= issue.message;
  }
  const ok = result.success && !errors.min && !errors.max && Object.keys(errors.row).length === 0;
  return { errors, body: ok ? (withRows ? { ...base, options } : base) : null };
}

function RuleFields({
  draft,
  errors,
  set,
}: {
  draft: GroupDraft;
  errors: GroupErrors;
  set: (patch: Partial<GroupDraft>) => void;
}) {
  const card = (active: boolean) =>
    `block cursor-pointer rounded-xl border p-3 ${active ? 'border-action bg-soft' : 'border-line bg-surface'}`;
  return (
    <fieldset className="space-y-2">
      <legend className="mb-1 text-[10px] font-semibold text-muted">Pelanggan harus memilih bagaimana?</legend>
      <label className={card(draft.rule === 'one')}>
        <span className="flex items-center gap-2 text-[12px] font-semibold text-ink">
          <input
            type="radio"
            name="aturan"
            className="h-5 w-5"
            checked={draft.rule === 'one'}
            onChange={() => set({ rule: 'one' })}
          />
          Wajib pilih satu
        </span>
        <span className="ml-7 block text-[10px] text-muted">Harus pilih tepat 1. Contoh: saus steak.</span>
      </label>
      <div className={card(draft.rule === 'many')}>
        <label className="flex cursor-pointer items-center gap-2 text-[12px] font-semibold text-ink">
          <input
            type="radio"
            name="aturan"
            className="h-5 w-5"
            checked={draft.rule === 'many'}
            onChange={() => set({ rule: 'many' })}
          />
          Boleh pilih beberapa
        </label>
        <span className="ml-7 block text-[10px] text-muted">Atur jumlahnya di bawah.</span>
        {draft.rule === 'many' && (
          <div className="ml-7 mt-2 grid grid-cols-2 gap-2">
            <Field label="Paling sedikit" error={errors.min}>
              <Input className={TAP} inputMode="numeric" value={draft.min} onChange={(e) => set({ min: e.target.value })} />
            </Field>
            <Field label="Paling banyak" error={errors.max}>
              <Input className={TAP} inputMode="numeric" value={draft.max} onChange={(e) => set({ max: e.target.value })} />
            </Field>
            <p className="col-span-2 text-[10px] text-faint">Isi 0 bila boleh dilewati.</p>
          </div>
        )}
      </div>
    </fieldset>
  );
}

function OptionEditor({
  label,
  draft,
  errors,
  saving,
  set,
  onCancel,
  onSave,
  extra,
}: {
  label: string;
  draft: OptionDraft;
  errors: OptionErrors;
  saving: boolean;
  set: (patch: Partial<OptionDraft>) => void;
  onCancel: () => void;
  onSave: () => void;
  extra?: ReactNode;
}) {
  return (
    <form
      aria-label={label}
      className="space-y-2 rounded-xl border border-action bg-soft p-2"
      noValidate
      onSubmit={(event) => {
        event.preventDefault();
        onSave();
      }}
    >
      <div className="grid gap-2 sm:grid-cols-[minmax(0,1fr)_160px]">
        <Field label="Nama pilihan" error={errors.name}>
          <Input className={TAP} value={draft.name} maxLength={60} onChange={(e) => set({ name: e.target.value })} />
        </Field>
        <Field label="Harga (Rp)" error={errors.price} hint="Isi 0 bila gratis.">
          <Input className={TAP} inputMode="numeric" value={draft.price} onFocus={(e) => e.currentTarget.select()} onChange={(e) => set({ price: e.target.value })} />
        </Field>
      </div>
      {errors.server && (
        <p className="text-[11px] text-out" role="alert">
          {errors.server}
        </p>
      )}
      <div className="flex flex-wrap justify-end gap-2">
        {extra}
        <Button size="sm" variant="ghost" className={TAP} onClick={onCancel}>
          Batal
        </Button>
        <Button size="sm" variant="dark" type="submit" className={TAP} disabled={saving}>
          {saving ? 'Menyimpan...' : 'Simpan'}
        </Button>
      </div>
    </form>
  );
}

export function MenuDetail({ productId }: { productId: string }) {
  const queryClient = useQueryClient();
  const { toast } = useToast();
  const { staff } = useAuth();
  const tenantId = staff?.tenantId ?? '';
  const entitlementsQuery = useEntitlements();
  const allowed = Boolean(staff?.permissions.includes('manage_products'));
  const modEnabled = hasFeature(entitlementsQuery.data, 'mod');
  const enabled = allowed && modEnabled && Boolean(tenantId);

  const [panel, setPanel] = useState<Panel>({ kind: 'none' });
  const [groupDraft, setGroupDraft] = useState<GroupDraft>(emptyDraft);
  const [groupErrors, setGroupErrors] = useState<GroupErrors>({ row: {} });
  const [optionDraft, setOptionDraft] = useState<OptionDraft>({ name: '', price: '0' });
  const [optionErrors, setOptionErrors] = useState<OptionErrors>({});
  const [existingId, setExistingId] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  const [extrasPicked, setExtrasPicked] = useState<string[]>([]);
  const [menuFor, setMenuFor] = useState<string | null>(null);
  const [previewSelected, setPreviewSelected] = useState<string[]>([]);
  const dirty = panel.kind !== 'none';

  // Kunci memuat tenantId agar data tenant lain tidak pernah tampil dari cache.
  const productQuery = useQuery({
    queryKey: [...queryKeys.products('detail'), productId, tenantId],
    queryFn: () => apiFetch<ProductDto>(`/products/${productId}`),
    enabled,
  });
  const groupsQuery = useQuery({
    queryKey: [...queryKeys.modifiers, 'groups', tenantId],
    queryFn: () => fetchAllPages<Group>('/modifier-groups'),
    enabled,
  });
  const modifiersQuery = useQuery({
    queryKey: [...queryKeys.modifiers, tenantId],
    queryFn: () => fetchAllPages<ModifierDto>('/modifiers'),
    enabled: enabled && panel.kind === 'extras',
  });
  const allProductsQuery = useQuery({
    queryKey: [...queryKeys.products('menu-detail'), tenantId],
    queryFn: () => fetchAllPages<ProductDto>('/products'),
    enabled,
  });

  useEffect(() => {
    if (!dirty) return;
    const warn = (event: BeforeUnloadEvent) => event.preventDefault();
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [dirty]);

  const saveMutation = useMutation({ mutationFn: (call: () => Promise<unknown>) => call() });
  const saving = saveMutation.isPending;

  function save(call: () => Promise<unknown>, onDone: () => void, onFail: (message: string) => void = (m) => toast(m, 'error')) {
    saveMutation.mutate(call, {
      onSuccess: onDone,
      onError: (error) => onFail(getApiErrorMessage(error)),
      onSettled: () => {
        void queryClient.invalidateQueries({ queryKey: ['products'] });
        void queryClient.invalidateQueries({ queryKey: queryKeys.modifiers });
      },
    });
  }

  // shortcut: hanya tautan di halaman ini dan beforeunload yang dicegat; tab navigasi shell tidak, sampai ada penjaga rute.
  function confirmLeave(event?: MouseEvent) {
    if (dirty && !window.confirm(LEAVE_TEXT)) {
      event?.preventDefault();
      return false;
    }
    return true;
  }

  function openNewGroup() {
    if (!confirmLeave()) return;
    setGroupDraft(emptyDraft());
    setGroupErrors({ row: {} });
    setExistingId(null);
    setSearch('');
    setPanel({ kind: 'group', tab: 'new' });
  }

  function openRule(group: Group) {
    if (!confirmLeave()) return;
    const one = group.minSelect === 1 && group.maxSelect === 1;
    setGroupDraft({ name: group.name, rule: one ? 'one' : 'many', min: String(group.minSelect), max: String(group.maxSelect), rows: [] });
    setGroupErrors({ row: {} });
    setMenuFor(null);
    setPanel({ kind: 'rule', groupId: group.id });
  }

  function openOption(groupId: string | null, modifier?: { id: string; name: string; price: number }) {
    if (!confirmLeave()) return;
    setOptionDraft({ name: modifier?.name ?? '', price: modifier ? String(modifier.price) : '0' });
    setOptionErrors({});
    setMenuFor(null);
    setPanel({ kind: 'option', groupId, modifierId: modifier?.id });
  }

  function openExtras() {
    if (!confirmLeave()) return;
    setExtrasPicked([]);
    setPanel({ kind: 'extras' });
  }

  const close = () => setPanel({ kind: 'none' });
  const setDraft = (patch: Partial<GroupDraft>) => setGroupDraft((current) => ({ ...current, ...patch }));
  const setRow = (index: number, patch: Partial<Row>) =>
    setDraft({ rows: groupDraft.rows.map((row, i) => (i === index ? { ...row, ...patch } : row)) });
  const moveRow = (index: number, delta: number) => {
    const rows = [...groupDraft.rows];
    const [moved] = rows.splice(index, 1);
    if (!moved) return;
    rows.splice(index + delta, 0, moved);
    setDraft({ rows });
  };

  if (!allowed) {
    return (
      <div>
        <PageHeader title="Detail menu" />
        <EmptyState
          title="Halaman ini hanya untuk pemilik atau manajer"
          description="Minta pemilik toko untuk mengatur pilihan menu."
        />
      </div>
    );
  }
  if (entitlementsQuery.isLoading) return <LoadingState label="Memuat..." />;
  if (!modEnabled) {
    return (
      <div>
        <PageHeader
          title="Detail menu"
          actions={
            <Link href="/app/products">
              <Button size="sm" className={TAP}>
                ← Kembali ke daftar
              </Button>
            </Link>
          }
        />
        <FeatureNotice feature="mod" />
      </div>
    );
  }

  const backButton = (
    <Link href="/app/products" onClick={(event) => confirmLeave(event)}>
      <Button size="sm" className={TAP}>
        ← Kembali ke daftar
      </Button>
    </Link>
  );

  if (productQuery.isLoading) return <LoadingState label="Memuat menu..." />;
  if (productQuery.isError) {
    const missing = productQuery.error instanceof ApiError && productQuery.error.status === 404;
    return (
      <div>
        <PageHeader title="Detail menu" actions={backButton} />
        {missing ? (
          <EmptyState title="Menu tidak ditemukan" description="Menu ini sudah dihapus atau bukan milik outlet ini." />
        ) : (
          <ErrorState
            description={getApiErrorMessage(productQuery.error)}
            action={
              <Button size="sm" className={TAP} onClick={() => void productQuery.refetch()}>
                Coba lagi
              </Button>
            }
          />
        )}
      </div>
    );
  }
  const product = productQuery.data;
  if (!product) return null;

  const groups = groupsQuery.data ?? [];
  const linked = product.modifiers;
  const linkedIds = new Set(linked.map((m) => m.id));
  const myGroups = groups
    .filter((g) => g.modifiers.some((m) => linkedIds.has(m.id)))
    .sort((a, b) => a.sortOrder - b.sortOrder || a.name.localeCompare(b.name, 'id'));
  const groupedIds = new Set(myGroups.flatMap((g) => g.modifiers.map((m) => m.id)));
  const extras = linked.filter((m) => !groupedIds.has(m.id));
  const otherProducts = (allProductsQuery.data ?? []).filter((p) => p.id !== product.id);
  const usersOf = (group: Group, products = otherProducts) =>
    products.filter((p) => p.modifiers.some((m) => group.modifiers.some((gm) => gm.id === m.id)));
  const hppEnabled = hasFeature(entitlementsQuery.data, 'hpp');

  // Pratinjau: data menu dari server ditambah isian yang belum disimpan.
  const draftGroups: ProductModifierGroup[] = [];
  const draftOptions: PickerOption[] = [];
  const highlight: string[] = [];
  let previewGroups = product.modifierGroups ?? [];
  if (panel.kind === 'group' && panel.tab === 'new') {
    const rule = draftRule(groupDraft);
    const rows = groupDraft.rows.filter((row) => row.name.trim() !== '');
    if (rule && rows.length > 0) {
      draftGroups.push({ id: DRAFT_GROUP, name: groupDraft.name.trim() || 'Grup baru', minSelect: rule.min, maxSelect: rule.max, sortOrder: 99999 });
      rows.forEach((row, index) =>
        draftOptions.push({ id: `${DRAFT_GROUP}-${row.key}`, name: row.name.trim(), price: priceOrZero(row.price), groupId: DRAFT_GROUP, sortOrder: index }),
      );
      highlight.push(DRAFT_GROUP);
    }
  }
  const chosen = panel.kind === 'group' && panel.tab === 'existing' ? groups.find((g) => g.id === existingId) : undefined;
  if (chosen?.isActive) {
    draftGroups.push({ id: chosen.id, name: chosen.name, minSelect: chosen.minSelect, maxSelect: chosen.maxSelect, sortOrder: 99999 });
    chosen.modifiers
      .filter((m) => m.isActive && !linkedIds.has(m.id))
      .forEach((m) => draftOptions.push({ ...m, groupId: chosen.id }));
    highlight.push(chosen.id);
  }
  if (panel.kind === 'rule') {
    const rule = draftRule(groupDraft);
    if (rule) {
      previewGroups = previewGroups.map((g) =>
        g.id === panel.groupId ? { ...g, name: groupDraft.name.trim() || g.name, minSelect: rule.min, maxSelect: rule.max } : g,
      );
      highlight.push(panel.groupId);
    }
  }
  if (panel.kind === 'option' && !panel.modifierId && optionDraft.name.trim() !== '') {
    draftOptions.push({ id: 'pilihan-baru', name: optionDraft.name.trim(), price: priceOrZero(optionDraft.price), groupId: panel.groupId, sortOrder: 99999 });
    if (panel.groupId) highlight.push(panel.groupId);
  }
  const previewProduct = {
    price: product.price,
    modifiers: [...linked, ...draftOptions],
    modifierGroups: [...previewGroups, ...draftGroups],
  };

  function submitGroup() {
    const { errors, body } = validateGroup(groupDraft, true);
    setGroupErrors(errors);
    if (!body) return;
    save(
      () => apiFetch(`/products/${product?.id}/modifier-groups`, { method: 'POST', body }),
      () => {
        toast('Grup pilihan disimpan.', 'success');
        close();
      },
      (message) =>
        setGroupErrors((current) => (/nama grup/i.test(message) ? { ...current, name: message } : { ...current, server: message })),
    );
  }

  function submitRule(group: Group) {
    const { errors, body } = validateGroup(groupDraft, false);
    setGroupErrors(errors);
    if (!body) return;
    save(
      () => apiFetch(`/modifier-groups/${group.id}`, { method: 'PATCH', body }),
      () => {
        toast('Aturan grup disimpan.', 'success');
        close();
      },
      (message) => setGroupErrors((current) => ({ ...current, server: message })),
    );
  }

  function submitOption(groupId: string | null, modifierId?: string) {
    const price = parseRupiah(optionDraft.price);
    const parsed = productModifierOptionCreateSchema.safeParse({ name: optionDraft.name, price: priceOrZero(optionDraft.price) });
    const errors: OptionErrors = {
      ...(parsed.success ? {} : { name: parsed.error.issues.find((i) => i.path[0] === 'name')?.message }),
      ...('error' in price ? { price: price.error } : {}),
    };
    setOptionErrors(errors);
    if (!parsed.success || 'error' in price) return;
    const body = { name: parsed.data.name, price: price.value };
    save(
      () =>
        modifierId
          ? // Tanpa `effects`: efek bahan yang ada tetap tersimpan.
            apiFetch(`/modifiers/${modifierId}`, { method: 'PATCH', body })
          : apiFetch(`/products/${product?.id}/modifier-options`, { method: 'POST', body: groupId ? { ...body, groupId } : body }),
      () => {
        toast(modifierId ? 'Pilihan diperbarui.' : 'Pilihan ditambahkan.', 'success');
        close();
      },
      (message) => setOptionErrors({ server: message }),
    );
  }

  function toggleOptionActive(modifier: { id: string; isActive: boolean }) {
    save(
      () =>
        modifier.isActive
          ? apiFetch(`/modifiers/${modifier.id}`, { method: 'DELETE' })
          : apiFetch(`/modifiers/${modifier.id}`, { method: 'PATCH', body: { isActive: true } }),
      () => {
        toast(modifier.isActive ? 'Pilihan dinonaktifkan.' : 'Pilihan diaktifkan lagi.', 'success');
        close();
      },
    );
  }

  function moveGroup(index: number, delta: number) {
    const order = [...myGroups];
    const [moved] = order.splice(index, 1);
    if (!moved) return;
    order.splice(index + delta, 0, moved);
    // Urutan melekat pada grup (berlaku di semua menu pemakainya); posisi di menu ini menjadi sortOrder.
    save(
      () =>
        Promise.all(
          order.map((g, i) =>
            g.sortOrder === i ? null : apiFetch(`/modifier-groups/${g.id}`, { method: 'PATCH', body: { sortOrder: i } }),
          ),
        ),
      () => undefined,
    );
  }

  function moveOption(group: Group, firstId: string, secondId: string) {
    // PUT mengganti seluruh isi grup: ambil anggota terbaru dulu agar pilihan yang baru ditambah staf lain tidak terlepas.
    save(async () => {
      const latest = (await fetchAllPages<Group>('/modifier-groups')).find((g) => g.id === group.id);
      const ids = (latest ?? group).modifiers.map((m) => m.id);
      const a = ids.indexOf(firstId);
      const b = ids.indexOf(secondId);
      if (a < 0 || b < 0) return null;
      ids[a] = secondId;
      ids[b] = firstId;
      return apiFetch(`/modifier-groups/${group.id}/modifiers`, { method: 'PUT', body: { modifierIds: ids } });
    }, () => undefined);
  }

  function detachGroup(group: Group) {
    const members = new Set(group.modifiers.map((m) => m.id));
    setMenuFor(null);
    save(
      async () => {
        // PUT mengganti seluruh daftar: ambil tautan terbaru dulu agar tambahan yang baru dipasang staf lain tidak ikut terhapus.
        const latest = await apiFetch<ProductDto>(`/products/${product?.id}`);
        return apiFetch(`/products/${product?.id}/modifiers`, {
          method: 'PUT',
          body: { modifierIds: latest.modifiers.filter((m) => !members.has(m.id)).map((m) => m.id) },
        });
      },
      () => toast(`${group.name} dilepas dari menu ini.`, 'success'),
    );
  }

  function toggleGroupActive(group: Group) {
    setMenuFor(null);
    save(
      () => apiFetch(`/modifier-groups/${group.id}`, { method: 'PATCH', body: { isActive: !group.isActive } }),
      () => toast(group.isActive ? 'Grup dinonaktifkan.' : 'Grup diaktifkan lagi.', 'success'),
    );
  }

  function deleteGroup(group: Group) {
    setMenuFor(null);
    save(
      () => apiFetch(`/modifier-groups/${group.id}`, { method: 'DELETE' }),
      () => toast('Grup dihapus.', 'success'),
    );
  }

  function attachExistingGroup() {
    if (!existingId) return;
    save(
      () => apiFetch(`/products/${product?.id}/modifier-groups/${existingId}`, { method: 'POST' }),
      () => {
        toast('Grup dipasang ke menu ini.', 'success');
        close();
      },
    );
  }

  function attachExtras() {
    save(
      () => apiFetch(`/products/${product?.id}/modifiers`, { method: 'POST', body: { modifierIds: extrasPicked } }),
      () => {
        toast('Tambahan dipasang ke menu ini.', 'success');
        close();
      },
    );
  }

  const editingOption = (modifier: { id: string; name: string; price: number; isActive: boolean }, groupId: string | null) =>
    panel.kind === 'option' && panel.modifierId === modifier.id ? (
      <OptionEditor
        label={`Ubah ${modifier.name}`}
        draft={optionDraft}
        errors={optionErrors}
        saving={saving}
        set={(patch) => setOptionDraft((current) => ({ ...current, ...patch }))}
        onCancel={close}
        onSave={() => submitOption(groupId, modifier.id)}
        extra={
          <Button
            size="sm"
            variant={modifier.isActive ? 'danger' : 'soft'}
            className={TAP}
            disabled={saving}
            onClick={() => toggleOptionActive(modifier)}
          >
            {modifier.isActive ? 'Nonaktifkan' : 'Aktifkan lagi'}
          </Button>
        }
      />
    ) : null;

  const addOptionEditor = (groupId: string | null, label: string) =>
    panel.kind === 'option' && !panel.modifierId && panel.groupId === groupId ? (
      <OptionEditor
        label={label}
        draft={optionDraft}
        errors={optionErrors}
        saving={saving}
        set={(patch) => setOptionDraft((current) => ({ ...current, ...patch }))}
        onCancel={close}
        onSave={() => submitOption(groupId)}
      />
    ) : null;

  const ruleBadge = (group: { name: string; minSelect: number; maxSelect: number }) => (
    <Badge tone={group.minSelect > 0 ? 'out' : 'muted'}>{describeModifierGroupRule(group)}</Badge>
  );

  const groupCard = (group: Group, index: number) => {
    const options = group.modifiers.filter((m) => linkedIds.has(m.id));
    const users = usersOf(group);
    const activeCount = options.filter((m) => m.isActive).length;
    return (
      <li key={group.id} className="rounded-xl border border-line" aria-label={`Grup ${group.name}`}>
        <div className="flex flex-wrap items-center gap-2 rounded-t-xl bg-soft px-3 py-2">
          <h3 className="text-[13px] font-bold text-ink">{group.name}</h3>
          {ruleBadge(group)}
          {!group.isActive && <Badge>Nonaktif</Badge>}
          {group.isActive && group.minSelect > activeCount && <Badge tone="out">Pilihan menu belum lengkap</Badge>}
          {users.length > 0 && <span className="text-[10px] text-muted">Dipakai juga di {names(users)}</span>}
          <div className="ml-auto flex flex-wrap items-center gap-1">
            <Button
              size="sm"
              variant="ghost"
              className={TAP}
              aria-label={`Naikkan grup ${group.name}`}
              disabled={index === 0 || saving}
              onClick={() => moveGroup(index, -1)}
            >
              ↑
            </Button>
            <Button
              size="sm"
              variant="ghost"
              className={TAP}
              aria-label={`Turunkan grup ${group.name}`}
              disabled={index === myGroups.length - 1 || saving}
              onClick={() => moveGroup(index, 1)}
            >
              ↓
            </Button>
            <Button size="sm" className={TAP} aria-label={`Ubah aturan ${group.name}`} onClick={() => openRule(group)}>
              Ubah aturan
            </Button>
            <Button
              size="sm"
              variant="ghost"
              className={TAP}
              aria-label={`Menu grup ${group.name}`}
              aria-expanded={menuFor === group.id}
              onClick={() => setMenuFor(menuFor === group.id ? null : group.id)}
            >
              ⋯
            </Button>
          </div>
          {menuFor === group.id && (
            <div role="menu" aria-label={`Menu grup ${group.name}`} className="flex w-full flex-wrap justify-end gap-1">
              <Button role="menuitem" size="sm" className={TAP} disabled={saving} onClick={() => detachGroup(group)}>
                Lepas dari menu ini
              </Button>
              <Button role="menuitem" size="sm" className={TAP} disabled={saving} onClick={() => toggleGroupActive(group)}>
                {group.isActive ? 'Nonaktifkan grup' : 'Aktifkan lagi'}
              </Button>
              {group.modifiers.length === 0 && (
                <Button role="menuitem" size="sm" variant="danger" className={TAP} disabled={saving} onClick={() => deleteGroup(group)}>
                  Hapus grup
                </Button>
              )}
            </div>
          )}
        </div>
        <div className="space-y-2 px-3 py-2">
          {panel.kind === 'rule' && panel.groupId === group.id && (
            <form
              aria-label={`Ubah aturan ${group.name}`}
              className="space-y-2 rounded-xl border border-action p-3"
              noValidate
              onSubmit={(event) => {
                event.preventDefault();
                submitRule(group);
              }}
            >
              <Field label="Nama grup" error={groupErrors.name}>
                <Input className={TAP} value={groupDraft.name} maxLength={60} onChange={(e) => setDraft({ name: e.target.value })} />
              </Field>
              <RuleFields draft={groupDraft} errors={groupErrors} set={setDraft} />
              {users.length > 0 && (
                <p className="rounded-lg bg-[#fdf0d6] p-2 text-[11px] text-low" role="note">
                  Dipakai juga di {names(users)}. Perubahan aturan dan nama berlaku juga di sana.
                </p>
              )}
              {groupErrors.server && (
                <p className="text-[11px] text-out" role="alert">
                  {groupErrors.server}
                </p>
              )}
              <div className="flex justify-end gap-2">
                <Button size="sm" variant="ghost" className={TAP} onClick={close}>
                  Batal
                </Button>
                <Button size="sm" variant="dark" type="submit" className={TAP} disabled={saving}>
                  {saving ? 'Menyimpan...' : 'Simpan aturan'}
                </Button>
              </div>
            </form>
          )}
          <ol className="grid gap-x-6 md:grid-cols-2" aria-label={`Pilihan ${group.name}`}>
            {options.map((m, i) => {
              const next = options[i + 1];
              const prev = options[i - 1];
              const missing = users.filter((p) => !p.modifiers.some((pm) => pm.id === m.id));
              return (
                <li key={m.id} className="border-b border-line py-1 text-[12px] md:col-span-1">
                  {editingOption(m, group.id) ?? (
                    <div className="flex flex-wrap items-center gap-1">
                      <span className="min-w-0 flex-1">
                        {m.name} {!m.isActive && <Badge>Nonaktif</Badge>}
                        {missing.length > 0 && (
                          <span className="block text-[10px] text-low">Belum terpasang di {names(missing)}</span>
                        )}
                      </span>
                      <span className="text-[11px] text-muted">{priceText(m.price)}</span>
                      <Button
                        size="sm"
                        variant="ghost"
                        className={TAP}
                        aria-label={`Naikkan ${m.name}`}
                        disabled={!prev || saving}
                        onClick={() => prev && moveOption(group, m.id, prev.id)}
                      >
                        ↑
                      </Button>
                      <Button
                        size="sm"
                        variant="ghost"
                        className={TAP}
                        aria-label={`Turunkan ${m.name}`}
                        disabled={!next || saving}
                        onClick={() => next && moveOption(group, m.id, next.id)}
                      >
                        ↓
                      </Button>
                      <Button size="sm" variant="ghost" className={TAP} aria-label={`Ubah ${m.name}`} onClick={() => openOption(group.id, m)}>
                        Ubah
                      </Button>
                    </div>
                  )}
                </li>
              );
            })}
          </ol>
          {addOptionEditor(group.id, `Tambah pilihan ke ${group.name}`) ?? (
            <Button size="sm" variant="ghost" className={TAP} onClick={() => openOption(group.id)}>
              + Tambah pilihan ke {group.name}
            </Button>
          )}
        </div>
      </li>
    );
  };

  const keyword = search.trim().toLowerCase();
  const newGroupForm = panel.kind === 'group' && (
    <section aria-label="Grup pilihan baru" className="space-y-3 rounded-xl border-2 border-action p-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="text-[14px] font-bold text-ink">Grup pilihan baru</h3>
        <div role="tablist" aria-label="Cara menambah grup" className="flex gap-1 rounded-full bg-soft p-1">
          {(['new', 'existing'] as const).map((tab) => (
            <button
              key={tab}
              type="button"
              role="tab"
              aria-selected={panel.tab === tab}
              className={`${TAP} rounded-full px-3 py-1.5 text-[11px] font-semibold ${panel.tab === tab ? 'bg-surface text-[#4a3fa8] shadow-soft' : 'text-muted'}`}
              onClick={() => setPanel({ kind: 'group', tab })}
            >
              {tab === 'new' ? 'Buat grup baru' : 'Pakai grup yang sudah ada'}
            </button>
          ))}
        </div>
      </div>
      {panel.tab === 'new' ? (
        <form
          className="space-y-3"
          noValidate
          onSubmit={(event) => {
            event.preventDefault();
            submitGroup();
          }}
        >
          <div className="grid gap-3 md:grid-cols-2">
            <Field label="Nama grup" hint="Contoh: Saus steak, Level pedas, Nasi" error={groupErrors.name}>
              <Input className={TAP} value={groupDraft.name} maxLength={60} onChange={(e) => setDraft({ name: e.target.value })} />
            </Field>
            <RuleFields draft={groupDraft} errors={groupErrors} set={setDraft} />
          </div>
          {draftRule(groupDraft) && groupDraft.name.trim() !== '' && (
            <p className="rounded-lg bg-accent p-2 text-[11px] font-semibold text-[#4a3fa8]">
              Di kasir tertulis: &quot;{groupDraft.name.trim()} ·{' '}
              {describeModifierGroupRule({ name: groupDraft.name, minSelect: draftRule(groupDraft)?.min ?? 0, maxSelect: draftRule(groupDraft)?.max ?? 1 })}&quot;
            </p>
          )}
          <fieldset className="space-y-2">
            <legend className="mb-1 text-[10px] font-semibold text-muted">
              Pilihan di grup ini (nama dan harga tambahan, isi 0 bila gratis)
            </legend>
            {groupDraft.rows.map((row, index) => (
              <div key={row.key} className="space-y-0.5">
                <div className="flex items-center gap-1">
                  <Input
                    aria-label={`Nama pilihan ${index + 1}`}
                    className={`${TAP} min-w-0 flex-1`}
                    value={row.name}
                    maxLength={60}
                    placeholder="Nama pilihan"
                    onChange={(e) => setRow(index, { name: e.target.value })}
                  />
                  {/* Input bawaan w-full; lebar harga diatur pembungkus agar kolom nama tidak menyempit. */}
                  <div className="w-28 shrink-0">
                  <Input
                    aria-label={`Harga pilihan ${index + 1}`}
                    className={TAP}
                    inputMode="numeric"
                    value={row.price}
                    onFocus={(e) => e.currentTarget.select()}
                    onChange={(e) => setRow(index, { price: e.target.value })}
                  />
                  </div>
                  <Button size="sm" variant="ghost" className={TAP} aria-label={`Naikkan pilihan ${index + 1}`} disabled={index === 0} onClick={() => moveRow(index, -1)}>
                    ↑
                  </Button>
                  <Button
                    size="sm"
                    variant="ghost"
                    className={TAP}
                    aria-label={`Turunkan pilihan ${index + 1}`}
                    disabled={index === groupDraft.rows.length - 1}
                    onClick={() => moveRow(index, 1)}
                  >
                    ↓
                  </Button>
                  <Button
                    size="sm"
                    variant="ghost"
                    className={TAP}
                    aria-label={`Hapus pilihan ${index + 1}`}
                    onClick={() => setDraft({ rows: groupDraft.rows.filter((_, i) => i !== index) })}
                  >
                    ✕
                  </Button>
                </div>
                {groupErrors.row[index]?.name && <p className="text-[10px] text-out">{groupErrors.row[index]?.name}</p>}
                {groupErrors.row[index]?.price && <p className="text-[10px] text-out">{groupErrors.row[index]?.price}</p>}
              </div>
            ))}
            {groupErrors.rows && <p className="text-[10px] text-out">{groupErrors.rows}</p>}
            <Button size="sm" variant="ghost" className={TAP} onClick={() => setDraft({ rows: [...groupDraft.rows, newRow()] })}>
              + Tambah pilihan
            </Button>
          </fieldset>
          {groupErrors.server && (
            <p className="text-[11px] text-out" role="alert">
              {groupErrors.server}
            </p>
          )}
          <div className="flex justify-end gap-2 border-t border-line pt-3">
            <Button variant="ghost" className={TAP} onClick={close}>
              Batal
            </Button>
            <Button variant="dark" type="submit" className={TAP} disabled={saving}>
              {saving ? 'Menyimpan...' : 'Simpan grup'}
            </Button>
          </div>
        </form>
      ) : (
        <div className="space-y-2">
          <p className="text-[11px] text-muted">
            Grup yang sama bisa dipakai di banyak menu. Ubah sekali, semua menu yang memakainya ikut berubah.
          </p>
          <Input type="search" aria-label="Cari grup" placeholder="Cari grup..." className={TAP} value={search} onChange={(e) => setSearch(e.target.value)} />
          {groups.length === 0 && <p className="text-[11px] text-muted">Belum ada grup di outlet ini.</p>}
          <ul className="space-y-2">
            {groups
              .filter((g) => g.name.toLowerCase().includes(keyword))
              .map((g) => {
                const used = myGroups.some((mine) => mine.id === g.id);
                const active = g.modifiers.filter((m) => m.isActive);
                const disabled = used || active.length === 0;
                const users = usersOf(g);
                return (
                  <li key={g.id} className={`rounded-xl border p-2 ${existingId === g.id ? 'border-action' : 'border-line'} ${disabled ? 'opacity-50' : ''}`}>
                    <label className={`flex items-start gap-2 ${disabled ? '' : 'cursor-pointer'}`}>
                      <input
                        type="radio"
                        name="grup-yang-ada"
                        className="mt-0.5 h-5 w-5"
                        aria-label={g.name}
                        disabled={disabled}
                        checked={existingId === g.id}
                        onChange={() => setExistingId(g.id)}
                      />
                      <span className="min-w-0 flex-1 text-[12px]">
                        <b>{g.name}</b> {ruleBadge(g)} {!g.isActive && <Badge>Nonaktif</Badge>}
                        <span className="block text-[10px] text-muted">
                          {active.length > 0
                            ? active.map((m) => (m.price > 0 ? `${m.name} ${priceText(m.price)}` : m.name)).join(', ')
                            : 'Belum ada pilihan aktif'}
                          {used ? ' · sudah dipakai menu ini' : users.length > 0 ? ` · dipakai di ${names(users)}` : ''}
                        </span>
                      </span>
                    </label>
                    {g.modifiers.length === 0 && (
                      <Button size="sm" variant="danger" className={TAP} aria-label={`Hapus grup ${g.name}`} disabled={saving} onClick={() => deleteGroup(g)}>
                        Hapus grup kosong
                      </Button>
                    )}
                  </li>
                );
              })}
          </ul>
          <div className="flex justify-end gap-2 border-t border-line pt-3">
            <Button variant="ghost" className={TAP} onClick={close}>
              Batal
            </Button>
            <Button variant="dark" className={TAP} disabled={!existingId || saving} onClick={attachExistingGroup}>
              {saving ? 'Menyimpan...' : 'Pakai di menu ini'}
            </Button>
          </div>
        </div>
      )}
    </section>
  );

  const extraCandidates = (modifiersQuery.data ?? [])
    .filter((m) => !m.groupId && m.isActive && !linkedIds.has(m.id))
    .sort((a, b) => a.name.localeCompare(b.name, 'id'));

  return (
    <div>
      <nav aria-label="Jejak" className="mb-1 text-[11px] text-muted">
        <Link href="/app/products" onClick={(event) => confirmLeave(event)}>
          Produk &amp; HPP
        </Link>{' '}
        › <b className="text-ink">{product.name}</b>
      </nav>
      <PageHeader
        title="Detail menu"
        description="Atur info menu dan pilihan yang ditanyakan ke pelanggan saat pesan."
        actions={
          <>
            {backButton}
            {hppEnabled && (
              <Link href={`/app/products?recipe=${product.id}`} onClick={(event) => confirmLeave(event)}>
                <Button size="sm" className={TAP}>
                  Resep
                </Button>
              </Link>
            )}
          </>
        }
      />
      <div className="grid gap-3 xl:grid-cols-[minmax(0,1fr)_380px]">
        <div className="min-w-0 space-y-3">
          <Card className="p-4">
            <div className="flex flex-wrap items-start gap-3">
              <div className="min-w-0 flex-1">
                <h2 className="text-[17px] font-bold text-ink">{product.name}</h2>
                <div className="mt-1 flex flex-wrap gap-1">
                  <Badge tone={productStatusTone(product.stockStatus)}>{productStatusLabel(product.stockStatus)}</Badge>
                  {product.modifiersIncomplete && <Badge tone="out">Pilihan menu belum lengkap</Badge>}
                </div>
                <dl className="mt-3 flex flex-wrap gap-x-8 gap-y-2 text-[12px]">
                  <div>
                    <dt className="text-[10px] text-muted">Harga</dt>
                    <dd className="font-mono font-semibold text-action">{formatIDR(product.price)}</dd>
                  </div>
                  <div>
                    <dt className="text-[10px] text-muted">Kategori</dt>
                    <dd className="font-semibold text-ink">{product.category.name}</dd>
                  </div>
                  <div>
                    <dt className="text-[10px] text-muted">Pilihan</dt>
                    <dd className="font-semibold text-ink">
                      {myGroups.length} grup · {extras.length} tambahan
                    </dd>
                  </div>
                </dl>
              </div>
              <Link href={`/app/products?edit=${product.id}`} onClick={(event) => confirmLeave(event)}>
                <Button size="sm" className={TAP}>
                  Ubah info
                </Button>
              </Link>
            </div>
          </Card>

          <Card className="space-y-3 p-4">
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div>
                <h2 className="text-[15px] font-bold text-ink">Pilihan untuk pelanggan</h2>
                <p className="text-[11px] text-muted">
                  Kasir dan pelanggan akan ditanya ini saat memesan menu ini. Pakai ↑ ↓ untuk ubah urutan.
                </p>
              </div>
              {panel.kind !== 'group' && (
                <Button variant="dark" className={TAP} onClick={openNewGroup}>
                  + Tambah grup pilihan
                </Button>
              )}
            </div>
            {groupsQuery.isLoading && <LoadingState label="Memuat grup..." />}
            {groupsQuery.isError && (
              <ErrorState
                description={getApiErrorMessage(groupsQuery.error)}
                action={
                  <Button size="sm" className={TAP} onClick={() => void groupsQuery.refetch()}>
                    Coba lagi
                  </Button>
                }
              />
            )}
            {groupsQuery.isSuccess && myGroups.length === 0 && panel.kind !== 'group' && (
              <p className="text-[11px] text-muted">
                Belum ada grup pilihan. Contoh: Saus steak (Wajib pilih 1), Level pedas (Pilih 1 sampai 2).
              </p>
            )}
            {myGroups.length > 0 && <ul className="space-y-3">{myGroups.map(groupCard)}</ul>}
            {groupsQuery.isSuccess && newGroupForm}
          </Card>

          <Card className="space-y-3 p-4">
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div>
                <h2 className="text-[15px] font-bold text-ink">Tambahan</h2>
                <p className="text-[11px] text-muted">Boleh dipilih bebas, tidak wajib. Contoh: ekstra kentang.</p>
              </div>
              <div className="flex flex-wrap gap-2">
                <Button className={TAP} onClick={openExtras}>
                  Pakai tambahan yang sudah ada
                </Button>
                <Button className={TAP} onClick={() => openOption(null)}>
                  + Tambah tambahan
                </Button>
              </div>
            </div>
            {groupsQuery.isSuccess && extras.length === 0 && <p className="text-[11px] text-muted">Belum ada tambahan.</p>}
            {groupsQuery.isSuccess && extras.length > 0 && (
              <ul className="grid gap-x-6 md:grid-cols-2" aria-label="Daftar tambahan">
                {extras.map((m) => (
                  <li key={m.id} className="border-b border-line py-1 text-[12px]">
                    {editingOption(m, null) ?? (
                      <div className="flex items-center gap-1">
                        <span className="min-w-0 flex-1">
                          {m.name} {!m.isActive && <Badge>Nonaktif</Badge>}
                        </span>
                        <span className="text-[11px] text-muted">{priceText(m.price)}</span>
                        <Button size="sm" variant="ghost" className={TAP} aria-label={`Ubah ${m.name}`} onClick={() => openOption(null, m)}>
                          Ubah
                        </Button>
                      </div>
                    )}
                  </li>
                ))}
              </ul>
            )}
            {addOptionEditor(null, 'Tambahan baru')}
            {panel.kind === 'extras' && (
              <section aria-label="Pakai tambahan yang sudah ada" className="space-y-2 rounded-xl border-2 border-action p-3">
                <h3 className="text-[13px] font-bold text-ink">Pakai tambahan yang sudah ada</h3>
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
                {modifiersQuery.isSuccess && extraCandidates.length === 0 && (
                  <p className="text-[11px] text-muted">Semua tambahan aktif sudah terpasang di menu ini.</p>
                )}
                <ul className="divide-y divide-line">
                  {extraCandidates.map((m) => (
                    <li key={m.id}>
                      <label className="flex min-h-[44px] cursor-pointer items-center gap-3 text-[12px]">
                        <input
                          type="checkbox"
                          className="h-5 w-5"
                          checked={extrasPicked.includes(m.id)}
                          onChange={(e) =>
                            setExtrasPicked((current) => (e.target.checked ? [...current, m.id] : current.filter((id) => id !== m.id)))
                          }
                        />
                        <span className="flex-1">{m.name}</span>
                        <span className="text-[11px] text-muted">{priceText(m.price)}</span>
                      </label>
                    </li>
                  ))}
                </ul>
                <div className="flex justify-end gap-2 border-t border-line pt-3">
                  <Button variant="ghost" className={TAP} onClick={close}>
                    Batal
                  </Button>
                  <Button variant="dark" className={TAP} disabled={extrasPicked.length === 0 || saving} onClick={attachExtras}>
                    {saving ? 'Menyimpan...' : 'Pasang ke menu ini'}
                  </Button>
                </div>
              </section>
            )}
          </Card>
        </div>

        <aside aria-label="Tampilan di kasir" className="xl:sticky xl:top-3 xl:self-start">
          <Card className="space-y-3 p-4">
            <div>
              <h2 className="text-[15px] font-bold text-ink">Tampilan di kasir</h2>
              <p className="text-[11px] text-muted">Pratinjau ikut berubah saat Anda mengisi formulir. Tidak menyimpan apa pun.</p>
            </div>
            <div className="rounded-2xl border border-line p-3">
              <h3 className="text-[15px] font-bold text-ink">{product.name}</h3>
              <p className="mb-2 text-[10px] text-muted">Pilih tambahan. Stok dihitung sesuai pilihan.</p>
              <ModifierPicker product={previewProduct} selected={previewSelected} onChange={setPreviewSelected} highlight={highlight} />
              <div className="mt-3 flex justify-between text-[12px] font-semibold">
                <span>Harga</span>
                <span className="font-mono">{formatIDR(unitPrice(previewProduct, previewSelected))}</span>
              </div>
            </div>
          </Card>
        </aside>
      </div>
    </div>
  );
}
