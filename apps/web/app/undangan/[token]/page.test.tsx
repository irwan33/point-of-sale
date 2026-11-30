import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const centralApi = vi.fn();
vi.mock('@/lib/central-api', () => ({ centralApi: (path: string) => centralApi(path) }));

import UndanganPage from './page';

const TOKEN = 'A'.repeat(43);
afterEach(cleanup);
beforeEach(() => centralApi.mockReset());

describe('halaman /undangan/<token>', () => {
  it('menampilkan tenant, staf, email Google, dan tombol Konfirmasi', async () => {
    centralApi.mockResolvedValue({
      status: 200,
      data: { tenantName: 'Kopi Sore', staffName: 'Rina', email: 'rina@example.com', role: 'MANAGER' },
    });
    render(await UndanganPage({ params: Promise.resolve({ token: TOKEN }) }));
    expect(centralApi).toHaveBeenCalledWith(`/public/invitations/${TOKEN}`);
    expect(screen.getByTestId('invitation-tenant').textContent).toBe('Kopi Sore');
    expect(screen.getByTestId('invitation-staff').textContent).toBe('Rina');
    expect(screen.getByTestId('invitation-email').textContent).toBe('rina@example.com');
    const confirm = screen.getByTestId('invitation-confirm');
    expect(confirm.textContent).toBe('Konfirmasi');
    expect(confirm.getAttribute('href')).toBe(`/api/v1/auth/google/start?mode=INVITE&invitation=${TOKEN}`);
    expect(document.querySelectorAll('script[src]').length).toBe(0);
  });

  it('menampilkan galat untuk undangan tidak valid, kedaluwarsa, atau sudah dipakai', async () => {
    centralApi.mockResolvedValue({ status: 404, data: null });
    render(await UndanganPage({ params: Promise.resolve({ token: TOKEN }) }));
    expect(screen.getByRole('alert').textContent).toContain('Tautan tidak valid');
    expect(screen.queryByTestId('invitation-confirm')).toBeNull();
  });

  it.each(['pendek', '../../admin', `${'A'.repeat(43)}?x=1`])('tidak memanggil API untuk token berbentuk salah %s', async (token) => {
    render(await UndanganPage({ params: Promise.resolve({ token }) }));
    expect(centralApi).not.toHaveBeenCalled();
    expect(screen.getByTestId('invitation-invalid')).toBeTruthy();
  });
});
