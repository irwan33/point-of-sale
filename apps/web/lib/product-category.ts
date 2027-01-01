import type { ProductDto } from './types';

/** Menu masuk sebuah kategori bila itu kategori utamanya atau salah satu kategori tambahannya. */
export const productInCategoryId = (product: ProductDto, categoryId: string) =>
  product.category.id === categoryId || (product.extraCategories ?? []).some((extra) => extra.id === categoryId);

export const productInCategoryName = (product: ProductDto, name: string) =>
  product.category.name === name || (product.extraCategories ?? []).some((extra) => extra.name === name);

/** Nama kategori untuk chip kasir: kategori utama dulu (urutan API), lalu kategori tambahan yang belum ada. */
export const categoryNames = (products: ProductDto[]) => {
  const primary = products.map((product) => product.category.name);
  const extras = products.flatMap((product) => (product.extraCategories ?? []).map((extra) => extra.name));
  return Array.from(new Set([...primary, ...extras]));
};
