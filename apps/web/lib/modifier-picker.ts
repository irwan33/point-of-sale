import { modifierGroupRuleError, type ProductModifierGroup } from '@pos/shared';

export interface PickerOption {
  id: string;
  name: string;
  price: number;
  groupId?: string | null;
  sortOrder?: number;
  isActive?: boolean;
}

export interface PickerProduct {
  price: number;
  modifiers: PickerOption[];
  modifierGroups?: ProductModifierGroup[];
}

export interface PickerSection {
  group: ProductModifierGroup;
  options: PickerOption[];
}

const byOrder = (a: { sortOrder?: number; name: string }, b: { sortOrder?: number; name: string }) =>
  (a.sortOrder ?? 0) - (b.sortOrder ?? 0) || a.name.localeCompare(b.name, 'id');

/**
 * Grup berurutan beserta pilihannya, lalu pilihan tanpa grup ("Tambahan").
 * Pilihan nonaktif dan pilihan di grup yang tidak ada di `modifierGroups` (grup nonaktif) disembunyikan.
 */
export function pickerSections(product: PickerProduct): { sections: PickerSection[]; extras: PickerOption[] } {
  const usable = product.modifiers.filter((option) => option.isActive !== false);
  const sections = [...(product.modifierGroups ?? [])]
    .sort(byOrder)
    .map((group) => ({
      group,
      options: usable.filter((option) => option.groupId === group.id).sort(byOrder),
    }))
    .filter((section) => section.options.length > 0);
  return { sections, extras: usable.filter((option) => !option.groupId).sort(byOrder) };
}

export function hasRequiredGroup(product: PickerProduct): boolean {
  return (product.modifierGroups ?? []).some((group) => group.minSelect >= 1);
}

/** Pesan aturan grup yang belum terpenuhi, memakai teks yang sama dengan server. */
export function groupErrors(product: PickerProduct, selected: string[]): string[] {
  return [...(product.modifierGroups ?? [])]
    .sort(byOrder)
    .map((group) =>
      modifierGroupRuleError(
        group,
        product.modifiers.filter((option) => option.groupId === group.id && selected.includes(option.id)).length,
      ),
    )
    .filter((message): message is string => message !== null);
}

/** Grup maks 1 = radio (mengganti pilihan lain di grup); grup lain menolak pilihan di atas maksimal. */
export function toggleOption(product: PickerProduct, selected: string[], id: string, checked: boolean): string[] {
  if (!checked) return selected.filter((current) => current !== id);
  if (selected.includes(id)) return selected;
  const option = product.modifiers.find((current) => current.id === id);
  const group = (product.modifierGroups ?? []).find((current) => current.id === option?.groupId);
  if (!group) return [...selected, id];
  const siblings = new Set(product.modifiers.filter((current) => current.groupId === group.id).map((m) => m.id));
  if (group.maxSelect === 1) return [...selected.filter((current) => !siblings.has(current)), id];
  if (selected.filter((current) => siblings.has(current)).length >= group.maxSelect) return selected;
  return [...selected, id];
}

/** Harga satu porsi = produk + semua pilihan (sama dengan server). */
export function unitPrice(product: PickerProduct, selected: string[]): number {
  return product.modifiers.reduce(
    (total, option) => (selected.includes(option.id) ? total + option.price : total),
    product.price,
  );
}

/** Pilihan terpilih dengan nama grup, urut grup lalu urutan pilihan; dipakai untuk label baris keranjang. */
export function selectedWithGroups(product: PickerProduct, selected: string[]) {
  const { sections, extras } = pickerSections(product);
  return [
    ...sections.flatMap((section) =>
      section.options.filter((o) => selected.includes(o.id)).map((o) => ({ name: o.name, groupName: section.group.name })),
    ),
    ...extras.filter((o) => selected.includes(o.id)).map((o) => ({ name: o.name, groupName: null })),
  ];
}

/**
 * Ringkasan pilihan per grup: ["Saus steak: Black pepper", "Sambal: SP, P", "Keju"].
 * Pilihan tanpa grup (termasuk baris pesanan lama) tampil apa adanya, diberi `ungroupedPrefix`.
 */
export function modifierLabels(
  items: Array<{ name: string; groupName?: string | null }>,
  ungroupedPrefix = '',
): string[] {
  const labels: Array<{ groupName: string | null; names: string[] }> = [];
  for (const item of items) {
    const group = item.groupName ? labels.find((label) => label.groupName === item.groupName) : undefined;
    if (group) group.names.push(item.name);
    else labels.push({ groupName: item.groupName || null, names: [item.name] });
  }
  return labels.map(({ groupName, names }) =>
    groupName ? `${groupName}: ${names.join(', ')}` : `${ungroupedPrefix}${names[0]}`,
  );
}
