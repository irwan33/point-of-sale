import { beforeEach, describe, expect, it, vi } from 'vitest';

const { apiFetch } = vi.hoisted(() => ({ apiFetch: vi.fn() }));

vi.mock('@/lib/api', () => ({ apiFetch }));

import { confirmNegativeCash } from './negative-cash';

describe('confirmNegativeCash', () => {
  const confirm = vi.fn();

  beforeEach(() => {
    apiFetch.mockReset();
    confirm.mockReset();
    vi.stubGlobal('window', { confirm });
  });

  it('tidak memanggil laporan atau konfirmasi untuk nominal nol', async () => {
    await expect(confirmNegativeCash(0, 'beban')).resolves.toBe(true);
    expect(apiFetch).not.toHaveBeenCalled();
    expect(confirm).not.toHaveBeenCalled();
  });

  it('lolos tanpa konfirmasi jika kas cukup', async () => {
    apiFetch.mockResolvedValue({ balance: { assets: { current: { cash: 100_000 } } } });
    await expect(confirmNegativeCash(50_000, 'beban')).resolves.toBe(true);
    expect(confirm).not.toHaveBeenCalled();
  });

  it('meminta konfirmasi jika kas menjadi negatif dan menghormati pilihan pengguna', async () => {
    apiFetch.mockResolvedValue({ balance: { assets: { current: { cash: 10_000 } } } });
    confirm.mockReturnValue(false);
    await expect(confirmNegativeCash(50_000, 'beban')).resolves.toBe(false);
    expect(confirm).toHaveBeenCalledOnce();

    confirm.mockReturnValue(true);
    await expect(confirmNegativeCash(50_000, 'beban')).resolves.toBe(true);
  });

  it('lolos jika laporan gagal dimuat', async () => {
    apiFetch.mockRejectedValue(new Error('offline'));
    await expect(confirmNegativeCash(50_000, 'beban')).resolves.toBe(true);
    expect(confirm).not.toHaveBeenCalled();
  });
});
