import { apiFetch } from './api';

const PAGE_SIZE = 100;
const MAX_PAGES = 50;

/**
 * Server membatasi satu halaman maksimal 100 data. Path pertama dipakai apa adanya (harus memuat limit=100);
 * halaman berikutnya menambah &page=N sampai halaman yang tidak penuh.
 * shortcut: batas 50 halaman (5.000 data), naikkan bila ada tenant yang melewatinya.
 */
export async function apiFetchAll<T>(path: string): Promise<T[]> {
  const items: T[] = [];
  for (let page = 1; page <= MAX_PAGES; page += 1) {
    const data = await apiFetch<T[]>(page === 1 ? path : `${path}${path.includes('?') ? '&' : '?'}page=${page}`);
    items.push(...data);
    if (data.length < PAGE_SIZE) break;
  }
  return items;
}
