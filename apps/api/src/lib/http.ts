import type { ApiSuccess, PaginationMeta } from '@pos/shared';

export function success<T>(data: T, meta?: PaginationMeta): ApiSuccess<T> {
  return meta ? { success: true, data, meta } : { success: true, data };
}

export function paginationMeta(total: number, page: number, limit: number): PaginationMeta {
  return {
    page,
    limit,
    total,
    totalPages: total === 0 ? 0 : Math.ceil(total / limit),
  };
}

export function paginateArray<T>(
  items: readonly T[],
  page: number,
  limit: number,
): { items: T[]; meta: PaginationMeta } {
  const total = items.length;
  const start = (page - 1) * limit;
  const pageItems = items.slice(start, start + limit);

  return {
    items: pageItems,
    meta: paginationMeta(total, page, limit),
  };
}
