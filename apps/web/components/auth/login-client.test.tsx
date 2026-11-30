import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('next/navigation', () => ({ useRouter: () => ({ replace: vi.fn(), push: vi.fn() }) }));
vi.mock('@/components/providers/auth-provider', () => ({ useAuth: () => ({ login: vi.fn() }) }));
vi.mock('@/lib/api', () => ({
  getApiErrorMessage: () => 'galat',
  apiFetch: async (path: string) =>
    path === '/public/staff'
      ? [
          { id: 'o', name: 'Owner Satu', role: 'OWNER', roleLabel: 'Pemilik' },
          { id: 'c', name: 'Kasir Satu', role: 'CASHIER', roleLabel: 'Kasir' },
          { id: 'k', name: 'Dapur Satu', role: 'KITCHEN', roleLabel: 'Dapur' },
        ]
      : { store: { name: 'Kopi Sore' } },
}));

import { LoginClient } from './login-client';

const HREF = 'http://localhost:3000/api/v1/auth/google/start?mode=LOGIN&tenant=kopisore';
afterEach(cleanup);

function renderLogin(googleHref: string | null = HREF) {
  render(
    <QueryClientProvider client={new QueryClient()}>
      <LoginClient googleHref={googleHref} />
    </QueryClientProvider>,
  );
}

describe('halaman login tenant', () => {
  it('menampilkan tombol Masuk dengan Google di samping PIN', async () => {
    renderLogin();
    await screen.findByText('Owner Satu');
    const button = screen.getByTestId('google-button');
    expect(button.textContent).toBe('Masuk dengan Google');
    expect(button.getAttribute('href')).toBe(HREF);
  });

  it('tetap menampilkan tombol Google untuk OWNER yang dipilih', async () => {
    renderLogin();
    await userEvent.click(await screen.findByText('Owner Satu'));
    expect(screen.getByTestId('google-button')).toBeTruthy();
    expect(screen.queryByTestId('pin-only-message')).toBeNull();
  });

  it.each(['Kasir Satu', 'Dapur Satu'])('menampilkan pesan PIN untuk %s tanpa tombol Google', async (name) => {
    renderLogin();
    await userEvent.click(await screen.findByText(name));
    expect(screen.getByTestId('pin-only-message').textContent).toContain('masuk dengan PIN');
    expect(screen.queryByTestId('google-button')).toBeNull();
  });

  it('tidak menampilkan tombol Google tanpa tenant', async () => {
    renderLogin(null);
    await screen.findByText('Owner Satu');
    expect(screen.queryByTestId('google-login')).toBeNull();
  });
});
