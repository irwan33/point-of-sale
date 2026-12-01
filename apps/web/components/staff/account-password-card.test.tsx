import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';

const apiFetch = vi.hoisted(() => vi.fn());
vi.mock('@/lib/api', async () => ({
  ...((await vi.importActual('@/lib/api')) as Record<string, unknown>),
  apiFetch: (...args: unknown[]) => apiFetch(...args),
}));
vi.mock('@/components/providers/auth-provider', () => ({
  useAuth: () => ({ staff: { id: 'staff-1', name: 'Sari', role: 'MANAGER', permissions: [] } }),
}));

import { AccountPasswordCard } from './account-password-card';

afterEach(() => {
  cleanup();
  apiFetch.mockReset();
});

function renderCard(account: Record<string, unknown>) {
  apiFetch.mockImplementation((path: string) =>
    path === '/auth/me/account' ? Promise.resolve(account) : Promise.resolve({ emailVerified: false, verificationSent: true }),
  );
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <AccountPasswordCard />
    </QueryClientProvider>,
  );
}

describe('kartu login username/email + password', () => {
  it('staf tanpa akun membuat username, email, dan password', async () => {
    renderCard({ linked: false, google: false, username: null, email: null, emailVerified: false, hasPassword: false });
    await waitFor(() => expect(document.querySelector('input[name="email"]')).not.toBeNull());
    await userEvent.type(document.querySelector('input[name="username"]')!, 'Sari.Kopi');
    await userEvent.type(document.querySelector('input[name="email"]')!, 'sari@example.com');
    await userEvent.type(document.querySelector('input[name="password"]')!, 'rahasia-kuat-2026');
    await userEvent.type(document.querySelector('input[name="confirm"]')!, 'rahasia-kuat-2026');
    await userEvent.click(screen.getByTestId('account-password-submit'));
    await waitFor(() => expect(screen.getByTestId('account-password-notice').textContent).toContain('verifikasi'));
    expect(apiFetch).toHaveBeenCalledWith('/auth/me/password', {
      method: 'POST',
      body: { username: 'sari.kopi', email: 'sari@example.com', password: 'rahasia-kuat-2026' },
    });
  });

  it('mengganti password meminta password saat ini dan tidak meminta email lagi', async () => {
    renderCard({ linked: true, google: true, username: 'sari', email: 'sari@example.com', emailVerified: true, hasPassword: true });
    await waitFor(() => expect(screen.getByTestId('account-password-status').textContent).toBe('Aktif'));
    expect(document.querySelector('input[name="email"]')).toBeNull();
    expect(document.querySelector('input[name="username"]')).toBeNull();
    await userEvent.type(document.querySelector('input[name="password"]')!, 'password-baru-2027');
    await userEvent.type(document.querySelector('input[name="confirm"]')!, 'password-baru-2027');
    await userEvent.click(screen.getByTestId('account-password-submit'));
    expect(screen.getByText('Isi password saat ini.')).toBeTruthy();
    expect(apiFetch).not.toHaveBeenCalledWith('/auth/me/password', expect.anything());
  });
});
