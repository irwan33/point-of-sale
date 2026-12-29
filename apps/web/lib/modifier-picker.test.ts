import { describe, expect, it } from 'vitest';

import { groupErrors, modifierLabels, pickerSections, toggleOption, unitPrice } from './modifier-picker';

const product = {
  price: 80000,
  modifierGroups: [
    { id: 'gk', name: 'Saus steak', minSelect: 1, maxSelect: 1, sortOrder: 0 },
    { id: 'gs', name: 'Sambal', minSelect: 1, maxSelect: 2, sortOrder: 1 },
  ],
  modifiers: [
    { id: 'bp', name: 'Black pepper', price: 0, groupId: 'gk', sortOrder: 0 },
    { id: 'mr', name: 'Mushroom', price: 0, groupId: 'gk', sortOrder: 1 },
    { id: 'sp', name: 'SP', price: 0, groupId: 'gs', sortOrder: 0 },
    { id: 's', name: 'S', price: 0, groupId: 'gs', sortOrder: 1 },
    { id: 'p', name: 'P', price: 0, groupId: 'gs', sortOrder: 2 },
    { id: 'up', name: 'Upgrade saus', price: 7000, groupId: null, sortOrder: 0 },
    { id: 'old', name: 'Saus lama', price: 0, groupId: 'gk', sortOrder: 2, isActive: false },
    { id: 'off', name: 'Grup nonaktif', price: 0, groupId: 'g-off', sortOrder: 0 },
  ],
};

describe('modifier-picker', () => {
  it('radio mengganti, kotak centang berhenti di maksimal, tanpa grup bebas', () => {
    expect(toggleOption(product, ['bp', 'up'], 'mr', true)).toEqual(['up', 'mr']);
    expect(toggleOption(product, ['sp', 'p'], 's', true)).toEqual(['sp', 'p']);
    expect(toggleOption(product, ['sp'], 'up', true)).toEqual(['sp', 'up']);
    expect(toggleOption(product, ['sp', 'p'], 'p', false)).toEqual(['sp']);
  });

  it('menyembunyikan pilihan nonaktif dan pilihan grup nonaktif', () => {
    const { sections, extras } = pickerSections(product);
    expect(sections.map((s) => [s.group.name, s.options.map((o) => o.name)])).toEqual([
      ['Saus steak', ['Black pepper', 'Mushroom']],
      ['Sambal', ['SP', 'S', 'P']],
    ]);
    expect(extras.map((o) => o.name)).toEqual(['Upgrade saus']);
  });

  it('Tambahan urut sortOrder lalu nama, apa pun urutan dari server', () => {
    const extrasProduct = { price: 10000, modifierGroups: [], modifiers: [
      { id: 'k', name: 'Ekstra kentang', price: 6000, groupId: null, sortOrder: 0 },
      { id: 'b', name: 'Basreng', price: 5000, groupId: null, sortOrder: 0 },
      { id: 'm', name: 'Ekstra saus madura', price: 3000, groupId: null, sortOrder: 0 },
    ] };
    expect(pickerSections(extrasProduct).extras.map((o) => o.name)).toEqual(['Basreng', 'Ekstra kentang', 'Ekstra saus madura']);
  });

  it('pesan grup kurang memakai teks server', () => {
    expect(groupErrors(product, [])).toEqual(['Saus steak: pilih tepat 1', 'Sambal: pilih 1 sampai 2']);
    expect(groupErrors(product, ['bp', 'sp'])).toEqual([]);
  });

  it('harga 2 x (80.000 + 0 + 0 + 7.000) = 174.000', () => {
    expect(unitPrice(product, ['bp', 'sp', 'p', 'up']) * 2).toBe(174000);
  });

  it('label per grup; tanpa grup diberi awalan', () => {
    expect(
      modifierLabels(
        [{ name: 'SP', groupName: 'Sambal' }, { name: 'Keju' }, { name: 'P', groupName: 'Sambal' }],
        '+ ',
      ),
    ).toEqual(['Sambal: SP, P', '+ Keju']);
  });
});
