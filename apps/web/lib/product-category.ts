import type { ProductDto } from './types';

/** Menu masuk sebuah kategori bila itu kategori utamanya atau salah satu kategori tambahannya. */
export const productInCategoryId = (product: ProductDto, categoryId: string) =>
  product.category.id === categoryId || (product.extraCategories ?? []).some((extra) => extra.id === categoryId);

export const productInCategoryName = (product: ProductDto, name: string) =>
  product.category.name === name || (product.extraCategories ?? []).some((extra) => extra.name === name);

/** Nama kategori untuk chip kasir menurut urutan Kelola kategori (sortOrder); sama rata: urutan kemunculan. */
export const categoryNames = (products: ProductDto[]) => {
  const seen = new Map<string, number>();
  for (const product of products) {
    for (const category of [product.category, ...(product.extraCategories ?? [])]) {
      if (!seen.has(category.name)) seen.set(category.name, category.sortOrder ?? 0);
    }
  }
  return [...seen.entries()].sort((a, b) => a[1] - b[1]).map(([name]) => name); // sort stabil
};
