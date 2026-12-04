import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import React from 'react';
import { afterEach, expect, it, vi } from 'vitest';

import { ToastProvider } from '@pos/ui';

const apiFetch = vi.hoisted(() => vi.fn());
vi.mock('@/lib/api', async () => {
  const original = (await vi.importActual('@/lib/api')) as Record<string, unknown>;
  return { ...original, apiFetch: (...args: unknown[]) => apiFetch(...args) };
});

import { PlanSwitch } from './plan-switch';

const ent = (code: string, name: string) => ({ plan: { code, name }, features: {} });

function renderSwitch() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={client}>
      <ToastProvider>
        <PlanSwitch />
      </ToastProvider>
    </QueryClientProvider>,
  );
}

afterEach(() => {
  cleanup();
  apiFetch.mockReset();
});

it('Basic -> tombol Ganti ke Expert mengirim kode internal USAHA', async () => {
  apiFetch.mockImplementation((path: string) => Promise.resolve(path === '/entitlements' ? ent('BASIC', 'Basic') : ent('USAHA', 'Expert')));
  renderSwitch();
  fireEvent.click(await screen.findByRole('button', { name: 'Ganti ke Expert' }));
  await waitFor(() => expect(apiFetch).toHaveBeenCalledWith('/billing/plan', { method: 'POST', body: { plan: 'USAHA' } }));
});

it('paket lama (Starter) tidak menampilkan ganti paket', async () => {
  apiFetch.mockImplementation(() => Promise.resolve(ent('STARTER', 'Starter')));
  renderSwitch();
  await waitFor(() => expect(apiFetch).toHaveBeenCalledWith('/entitlements'));
  expect(screen.queryByTestId('plan-switch')).toBeNull();
});
