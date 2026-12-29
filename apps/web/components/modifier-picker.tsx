'use client';

import { describeModifierGroupRule, formatIDR } from '@pos/shared';
import type { ReactNode } from 'react';

import { pickerSections, toggleOption, type PickerOption, type PickerProduct } from '@/lib/modifier-picker';

const priceText = (price: number) => (price > 0 ? `+${formatIDR(price)}` : '');

/** Pemilih tambahan per grup untuk kasir dan pelanggan. Grup maks 1 = radio; lainnya kotak centang berbatas maksimal. */
export function ModifierPicker({
  product,
  selected,
  onChange,
  highlight = [],
}: {
  product: PickerProduct;
  selected: string[];
  onChange: (next: string[]) => void;
  /** Grup yang sedang diisi di halaman Detail menu: bingkai ungu dan label "Baru". */
  highlight?: string[];
}) {
  const { sections, extras } = pickerSections(product);

  const row = (option: PickerOption, input: ReactNode) => (
    <label key={option.id} className="flex min-h-[44px] cursor-pointer items-center gap-3 border-b border-line py-1 text-[12px] last:border-0">
      {input}
      <span className="flex-1">{option.name}</span>
      {option.price > 0 && <span className="text-[11px] text-muted">{priceText(option.price)}</span>}
    </label>
  );

  const toggle = (id: string, checked: boolean) => onChange(toggleOption(product, selected, id, checked));

  return (
    <div className="space-y-3">
      {sections.map(({ group, options }) => {
        const radio = group.maxSelect === 1;
        const count = options.filter((option) => selected.includes(option.id)).length;
        return (
          <fieldset
            key={group.id}
            className={`rounded-xl border px-3 py-2 ${highlight.includes(group.id) ? 'border-action' : 'border-line'}`}
          >
            <legend className="px-1 text-[12px] font-semibold text-ink">
              {group.name} <span className="font-normal text-muted">· {describeModifierGroupRule(group)}</span>
              {highlight.includes(group.id) && (
                <span className="ml-1 rounded-full bg-action px-1.5 py-0.5 text-[9px] font-bold text-white">Baru</span>
              )}
            </legend>
            {options.map((option) => {
              const checked = selected.includes(option.id);
              return row(
                option,
                <input
                  type={radio ? 'radio' : 'checkbox'}
                  name={`grup-${group.id}`}
                  className="h-5 w-5"
                  checked={checked}
                  disabled={!radio && !checked && count >= group.maxSelect}
                  // Radio opsional bisa dikosongkan lagi dengan ketukan kedua.
                  onClick={radio && checked && group.minSelect === 0 ? () => toggle(option.id, false) : undefined}
                  onChange={(event) => toggle(option.id, event.target.checked)}
                />,
              );
            })}
          </fieldset>
        );
      })}
      {extras.length > 0 && (
        <fieldset className="rounded-xl border border-line px-3 py-2">
          {sections.length > 0 && <legend className="px-1 text-[12px] font-semibold text-ink">Tambahan</legend>}
          {extras.map((option) =>
            row(
              option,
              <input
                type="checkbox"
                className="h-5 w-5"
                checked={selected.includes(option.id)}
                onChange={(event) => toggle(option.id, event.target.checked)}
              />,
            ),
          )}
        </fieldset>
      )}
    </div>
  );
}
