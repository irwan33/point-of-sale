import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, render, screen } from '@testing-library/react';
import React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';

const apiFetch = vi.hoisted(() => vi.fn());

vi.mock('@/lib/api', async () => {
  const original = (await vi.importActual('@/lib/api')) as Record<string, unknown>;
  return { ...original, apiFetch: (...args: unknown[]) => apiFetch(...args) };
});
vi.mock('@/components/providers/auth-provider', () => ({
  useAuth: () => ({
    staff: { id: 's1', name: 'Pemilik', role: 'OWNER', permissions: ['view_reports'] },
    logout: vi.fn(),
  }),
}));
vi.mock('next/navigation', () => ({
  usePathname: () => '/app/pos',
  useRouter: () => ({ replace: vi.fn() }),
}));

import { StaffShell } from './staff-shell';

const endsAt = new Date(Date.now() + 14 * 86_400_000).toISOString();

function renderShell() {
  apiFetch.mockImplementation((path: string) => {
    if (path === '/store')
      return Promise.resolve({ name: 'Warkop', logoUrl: null, operatingStatus: { isOpen: false } });
    if (path === '/entitlements')
      return Promise.resolve({
        plan: { code: 'BASIC', name: 'Basic' },
        status: 'TRIAL',
        endsAt,
        features: {},
        limits: {},
        usage: {},
      });
    return Promise.resolve({ linked: false });
  });
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <StaffShell>
        <p>isi</p>
      </StaffShell>
    </QueryClientProvider>,
  );
}

afterEach(() => {
  cleanup();
  apiFetch.mockReset();
});

describe('StaffShell: masa trial', () => {
  it('ditampilkan di header sebelum nama staf; pita di bawah header hanya untuk ponsel', async () => {
    renderShell();
    const badge = await screen.findByTestId('trial-badge');
    expect(badge.textContent).toMatch(/^Masa trial · sisa 1[34] hari$/);
    const staffBadge = screen.getByText('Pemilik · Pemilik');
    expect(
      badge.compareDocumentPosition(staffBadge) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
    const band = screen.getByText(/berakhir/).closest('div');
    expect(band?.className).toContain('sm:hidden');
  });
});
