import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

const centralApi = vi.fn();
vi.mock('@/lib/central-api', () => ({ centralApi: (path: string) => centralApi(path) }));

import PilihTenantPage from './page';

afterEach(cleanup);

describe('halaman /pilih-tenant', () => {
  it('menampilkan tenant beserta peran dan form POST ke select-tenant', async () => {
    centralApi.mockResolvedValue({
      status: 200,
      data: { tenants: [{ slug: 'kopisore', name: 'Kopi Sore', role: 'OWNER' }, { slug: 'roti', name: 'Roti Pagi', role: 'MANAGER' }] },
    });
    render(await PilihTenantPage());
    expect(centralApi).toHaveBeenCalledWith('/auth/google/tenants');
    expect(screen.getByTestId('tenant-kopisore').textContent).toBe('Kopi Sore Pemilik');
    expect(screen.getByTestId('tenant-roti').textContent).toBe('Roti Pagi Manajer');
    const form = screen.getByTestId('tenant-roti').closest('form');
    expect(form?.getAttribute('method')).toBe('post');
    expect(form?.getAttribute('action')).toBe('/api/v1/auth/google/select-tenant');
    expect(form?.querySelector('input[name="tenant"]')?.getAttribute('value')).toBe('roti');
  });

  it('menampilkan sesi kedaluwarsa bila cookie pemilih tidak valid', async () => {
    centralApi.mockResolvedValue({ status: 401, data: null });
    render(await PilihTenantPage());
    expect(screen.getByTestId('picker-expired').textContent).toContain('kedaluwarsa');
    expect(screen.queryByTestId('tenant-list')).toBeNull();
  });
});
