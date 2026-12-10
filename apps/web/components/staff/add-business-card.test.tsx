import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';

const apiFetch = vi.hoisted(() => vi.fn());
const role = vi.hoisted(() => ({ value: 'OWNER' }));

vi.mock('@/lib/api', async () => {
  const original = (await vi.importActual('@/lib/api')) as Record<string, unknown>;
  return { ...original, apiFetch: (...args: unknown[]) => apiFetch(...args) };
});
vi.mock('@/components/providers/auth-provider', () => ({
  useAuth: () => ({ staff: { id: 's1', name: 'Pemilik', role: role.value, permissions: [] } }),
}));

import { AddBusinessCard } from './add-business-card';

function renderCard() {
  const client = new QueryClient({ defaultOptions: { mutations: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <AddBusinessCard />
    </QueryClientProvider>,
  );
}

afterEach(() => {
  cleanup();
  apiFetch.mockReset();
  vi.unstubAllGlobals();
  role.value = 'OWNER';
});

describe('Tambah usaha di Pengaturan', () => {
  it('hanya pemilik yang melihat tombol', () => {
    for (const other of ['MANAGER', 'CASHIER', 'KITCHEN']) {
      role.value = other;
      renderCard();
      expect(screen.queryByTestId('add-business')).toBeNull();
      cleanup();
    }
    role.value = 'OWNER';
    renderCard();
    expect(screen.getByTestId('add-business').textContent).toBe('+ Tambah usaha');
  });

  it('klik: kode ganti usaha lalu buka domain pusat dengan next=tambah', async () => {
    const assign = vi.fn();
    vi.stubGlobal('location', { ...window.location, assign });
    apiFetch.mockResolvedValue({ redirectUrl: 'https://ubykasir.com/api/v1/auth/resume?code=abc' });
    renderCard();
    fireEvent.click(screen.getByTestId('add-business'));
    await waitFor(() =>
      expect(assign).toHaveBeenCalledWith(
        'https://ubykasir.com/api/v1/auth/resume?code=abc&next=tambah',
      ),
    );
    expect(apiFetch).toHaveBeenCalledWith('/auth/switch', { method: 'POST' });
  });

  it('akun belum tertaut: pesan dari server tampil', async () => {
    const { ApiError } = await import('@/lib/api');
    apiFetch.mockRejectedValue(
      new ApiError(
        'forbidden',
        'Buat akun login di Pengaturan > Akun saya untuk berganti usaha.',
        403,
      ),
    );
    renderCard();
    fireEvent.click(screen.getByTestId('add-business'));
    expect(await screen.findByRole('alert')).toHaveTextContent('Buat akun login');
  });
});
