import { describe, expect, it } from 'vitest';

import type { IngredientDto, ProductDto } from '@/lib/types';

import { parseRecipe, templateRow } from './product-csv-card';

function product(overrides: Partial<ProductDto>): ProductDto {
  return {
    id: 'p',
    name: 'Produk',
    description: '',
    category: { id: 'c1', name: 'Paket' },
    price: 20000,
    imageUrl: '',
    isTracked: true,
    isActive: true,
    publishedChannels: { POS: true, QR: true, WEB: false },
    recipe: [],
    hpp: 3500,
    marginPercent: 83,
    capacity: 100,
    stockStatus: 'AVAILABLE',
    ...overrides,
  } as ProductDto;
}

const line = (ingredientName: string, quantity: number) => ({ ingredientName, quantity }) as ProductDto['recipe'][number];

describe('templateRow', () => {
  it('memakai produk aktif pertama yang punya resep; kolom hitungan dikosongkan', () => {
    const rows = templateRow(
      [
        product({ name: 'Tanpa resep' }),
        product({ name: 'Nonaktif', isActive: false, recipe: [line('Ayam', 1)] }),
        product({ name: 'packet nasi ayam', category: { id: 'c2', name: 'peket' } as ProductDto['category'], recipe: [line('Ayam', 1), line('nasi', 1)] }),
      ],
      [],
    );
    expect(rows).toEqual(['packet nasi ayam', '', 'peket', '20000', '', 'true', 'POS|QR', 'Ayam=1; nasi=1', '', '', '', '']);
  });

  it('tanpa produk beresep memakai bahan pertama di Inventory; tanpa bahan, produk tanpa pelacakan stok', () => {
    const ingredients = [{ name: 'Biji kopi' }] as IngredientDto[];
    expect(templateRow([], ingredients)).toEqual(['Contoh Produk', 'Deskripsi produk', 'Menu', '25000', '', 'true', 'POS|QR|WEB', 'Biji kopi=1', '', '', '', '']);
    expect(templateRow([], []).slice(5, 8)).toEqual(['false', 'POS|QR|WEB', '']);
  });
});

describe('parseRecipe (kartu lama, P-007a kriteria 7)', () => {
  const ingredients = new Map([['gula', { id: 'g1', name: 'Gula' } as IngredientDto]]);

  it('takaran "0.5" hasil ekspor terbaca 0,5, bukan 5', () => {
    expect(parseRecipe('Gula=0.5', ingredients)).toEqual([{ ingredientId: 'g1', quantity: 0.5 }]);
    expect(parseRecipe('Gula=0,5', ingredients)).toEqual([{ ingredientId: 'g1', quantity: 0.5 }]);
  });

  it('takaran ambigu "1.125" ditolak, tidak disimpan 1125', () => {
    expect(() => parseRecipe('Gula=1.125', ingredients)).toThrow('Takaran Gula: Angka "1.125" bisa berarti dua hal. Tulis 1125 atau 1,125.');
  });
});
