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

const HREF = 'http://localhost:3000/masuk';
afterEach(cleanup);

function renderLogin(centralLoginHref: string | null = HREF) {
  render(
    <QueryClientProvider client={new QueryClient()}>
      <LoginClient centralLoginHref={centralLoginHref} />
    </QueryClientProvider>,
  );
}

describe('halaman login tenant', () => {
  it('menampilkan tautan masuk email pemilik/manajer di samping PIN', async () => {
    renderLogin();
    await screen.findByText('Owner Satu');
    const link = screen.getByRole('link', { name: /masuk dengan email/ });
    expect(link.getAttribute('href')).toBe(HREF);
  });

  it('tetap menampilkan tautan email untuk OWNER yang dipilih', async () => {
    renderLogin();
    await userEvent.click(await screen.findByText('Owner Satu'));
    expect(screen.getByRole('link', { name: /masuk dengan email/ })).toBeTruthy();
    expect(screen.queryByTestId('pin-only-message')).toBeNull();
  });

  it.each(['Kasir Satu', 'Dapur Satu'])('menampilkan pesan PIN untuk %s tanpa tautan email', async (name) => {
    renderLogin();
    await userEvent.click(await screen.findByText(name));
    expect(screen.getByTestId('pin-only-message').textContent).toContain('masuk dengan PIN');
    expect(screen.queryByRole('link', { name: /masuk dengan email/ })).toBeNull();
  });

  it('tidak menampilkan tautan email tanpa tenant', async () => {
    renderLogin(null);
    await screen.findByText('Owner Satu');
    expect(screen.queryByTestId('central-login')).toBeNull();
  });
});
