import { beforeEach, describe, expect, it, vi } from 'vitest';

const apiFetch = vi.hoisted(() => vi.fn());
vi.mock('./api', () => ({ apiFetch: (...args: unknown[]) => apiFetch(...args) }));

import { apiFetchAll } from './api-all';

const page = (from: number, count: number) => Array.from({ length: count }, (_, i) => ({ id: from + i }));

describe('apiFetchAll', () => {
  beforeEach(() => apiFetch.mockReset());

  it('daftar kurang dari satu halaman: satu permintaan dengan path asli', async () => {
    apiFetch.mockResolvedValueOnce(page(1, 40));
    expect(await apiFetchAll('/products?limit=100&includeInactive=true')).toHaveLength(40);
    expect(apiFetch.mock.calls.map((call) => call[0])).toEqual(['/products?limit=100&includeInactive=true']);
  });

  it('130 data: halaman kedua diminta dan digabung berurutan', async () => {
    apiFetch.mockResolvedValueOnce(page(1, 100)).mockResolvedValueOnce(page(101, 30));
    const all = await apiFetchAll<{ id: number }>('/products?limit=100');
    expect(all).toHaveLength(130);
    expect(all[100]).toEqual({ id: 101 });
    expect(apiFetch.mock.calls.map((call) => call[0])).toEqual(['/products?limit=100', '/products?limit=100&page=2']);
  });

  it('tepat 100 data: halaman berikutnya kosong dan berhenti', async () => {
    apiFetch.mockResolvedValueOnce(page(1, 100)).mockResolvedValueOnce([]);
    expect(await apiFetchAll('/categories?limit=100')).toHaveLength(100);
    expect(apiFetch).toHaveBeenCalledTimes(2);
  });

  it('galat di halaman kedua dilempar, bukan daftar terpotong diam-diam', async () => {
    apiFetch.mockResolvedValueOnce(page(1, 100)).mockRejectedValueOnce(new Error('putus'));
    await expect(apiFetchAll('/products?limit=100')).rejects.toThrow('putus');
  });

  it('berhenti di batas 50 halaman agar tidak berputar tanpa akhir', async () => {
    apiFetch.mockImplementation(() => Promise.resolve(page(1, 100)));
    expect(await apiFetchAll('/products?limit=100')).toHaveLength(5000);
    expect(apiFetch).toHaveBeenCalledTimes(50);
  });
});
