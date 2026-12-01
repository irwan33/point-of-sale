import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

const centralApi = vi.fn();
vi.mock('@/lib/central-api', () => ({ centralApi: (path: string) => centralApi(path) }));

import PilihTenantPage from './page';

afterEach(cleanup);

const tenants = [
  { slug: 'kopisore', name: 'Kopi Sore', logoUrl: null, outlets: 3, roles: [{ staffId: 's1', role: 'OWNER' }] },
  { slug: 'roti', name: 'Roti Pagi', logoUrl: null, outlets: 1, roles: [{ staffId: 's2', role: 'MANAGER' }] },
];

describe('halaman /pilih-tenant', () => {
  it('menampilkan usaha dengan peran dan jumlah outlet dari API pemilih', async () => {
    centralApi.mockResolvedValue({ status: 200, data: { email: 'pemilik@example.com', tenants } });
    render(await PilihTenantPage({}));
    expect(centralApi).toHaveBeenCalledWith('/auth/google/tenants');
    expect(screen.getByTestId('tenant-kopisore').textContent).toContain('Kopi Sore');
    expect(screen.getByTestId('tenant-kopisore').textContent).toContain('Pemilik · 3 outlet');
    expect(screen.getByTestId('tenant-roti').textContent).toContain('Manajer · 1 outlet');
    expect(screen.getByTestId('picker-email').textContent).toBe('pemilik@example.com');
    expect(screen.getByTestId('login-steps').querySelector('[aria-current="step"]')?.textContent).toContain('Usaha');
  });

  it('menandai usaha saat ini ketika dibuka dari ganti usaha', async () => {
    centralApi.mockResolvedValue({ status: 200, data: { email: null, tenants } });
    render(await PilihTenantPage({ searchParams: Promise.resolve({ dari: 'roti' }) }));
    expect(screen.getByTestId('tenant-roti').textContent).toContain('Saat ini');
    expect(screen.getByTestId('tenant-kopisore').textContent).not.toContain('Saat ini');
  });

  it('menampilkan sesi kedaluwarsa bila cookie pemilih tidak valid', async () => {
    centralApi.mockResolvedValue({ status: 401, data: null });
    render(await PilihTenantPage({}));
    expect(screen.getByTestId('picker-expired').textContent).toContain('kedaluwarsa');
    expect(screen.queryByTestId('tenant-list')).toBeNull();
  });

  it('menampilkan keadaan kosong bila identitas tidak punya usaha aktif', async () => {
    centralApi.mockResolvedValue({ status: 200, data: { email: 'baru@example.com', tenants: [] } });
    render(await PilihTenantPage({}));
    expect(screen.getByTestId('picker-empty').textContent).toContain('baru@example.com');
  });
});
