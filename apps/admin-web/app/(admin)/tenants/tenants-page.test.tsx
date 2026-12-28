import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { ToastProvider } from '@pos/ui';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';

const adminFetch = vi.hoisted(() => vi.fn());

vi.mock('@/lib/api', async () => {
  const original = (await vi.importActual('@/lib/api')) as Record<string, unknown>;
  return { ...original, adminFetch: (...args: unknown[]) => adminFetch(...args) };
});

import AdminTenantsPage from './page';

const tenant = {
  id: 't1',
  name: 'Warkop Ujo',
  slug: 'warkopujo',
  ownerName: 'Ujo',
  status: 'TRIAL',
  plan: { id: 'p1', name: 'Basic', price: 0 },
  trialEndsAt: null,
  subscriptionEndsAt: null,
  suspendedAt: null,
  terminatedAt: null,
  deleteAfter: null,
  notes: '',
  subdomainUrl: 'http://warkopujo.localhost',
  ownerSetupPending: false,
  usage: { outlets: 1, staff: 1, products: 0 },
  createdAt: '2026-12-01T00:00:00.000Z',
  updatedAt: '2026-12-01T00:00:00.000Z',
};

afterEach(() => {
  cleanup();
  adminFetch.mockReset();
});

function renderPage() {
  adminFetch.mockImplementation((path: string, init?: { method?: string }) => {
    if (path === '/admin/plans') return Promise.resolve([]);
    if (path.startsWith('/admin/tenants?')) return Promise.resolve([tenant]);
    if (path === '/admin/tenants/t1' && !init) {
      return Promise.resolve({ tenant, entitlements: {}, contact: { email: 'ujo@example.com', address: 'Jl. Kopi 3' } });
    }
    return Promise.resolve({ id: 't1' });
  });
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <ToastProvider>
        <AdminTenantsPage />
      </ToastProvider>
    </QueryClientProvider>,
  );
}

describe('admin tenants: info dan hapus', () => {
  it('Info menampilkan nama, email, alamat', async () => {
    renderPage();
    fireEvent.click(await screen.findByRole('button', { name: 'Info' }));
    expect(await screen.findByText('ujo@example.com')).toBeTruthy();
    expect(screen.getByText('Jl. Kopi 3')).toBeTruthy();
  });

  it('Hapus permanen terkunci sampai slug cocok, lalu mengirim DELETE dengan slug', async () => {
    renderPage();
    fireEvent.click(await screen.findByRole('button', { name: 'Hapus' }));
    const confirm = screen.getByRole('button', { name: 'Hapus permanen' }) as HTMLButtonElement;
    expect(confirm.disabled).toBe(true);
    fireEvent.change(screen.getByPlaceholderText('warkopujo'), { target: { value: 'warkop' } });
    expect(confirm.disabled).toBe(true);
    fireEvent.change(screen.getByPlaceholderText('warkopujo'), { target: { value: 'warkopujo' } });
    fireEvent.click(confirm);
    await vi.waitFor(() =>
      expect(adminFetch).toHaveBeenCalledWith('/admin/tenants/t1', { method: 'DELETE', body: { confirmSlug: 'warkopujo' } }),
    );
  });
});

describe('admin tenants: add-on Meja & QR', () => {
  const entitlements = (planFeatures: string[]) => ({
    plan: { features: planFeatures },
    features: { hpp: false, qr: planFeatures.includes('qr'), kds: true, web: false, crm: false, exp: false },
    limits: { outlets: 1, staff: null, products: null },
  });

  function renderDetail(planFeatures: string[], qrAddon: boolean) {
    adminFetch.mockImplementation((path: string, init?: { method?: string }) => {
      if (path === '/admin/plans') return Promise.resolve([]);
      if (path.startsWith('/admin/tenants?')) return Promise.resolve([tenant]);
      if (path === '/admin/tenants/t1' && !init) {
        return Promise.resolve({ tenant, entitlements: entitlements(planFeatures), addons: { qr: qrAddon }, contact: { email: null, address: null } });
      }
      return Promise.resolve({ id: 't1' });
    });
    render(
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <ToastProvider>
          <AdminTenantsPage />
        </ToastProvider>
      </QueryClientProvider>,
    );
  }

  it('Perpanjang mengirim jumlah hari dari isian; di luar 1-365 tombol terkunci', async () => {
    renderDetail([], false);
    fireEvent.click(await screen.findByRole('button', { name: 'Buka' }));
    const days = await screen.findByLabelText('Jumlah hari');
    fireEvent.change(days, { target: { value: '400' } });
    expect((screen.getByRole('button', { name: /^Perpanjang/ }) as HTMLButtonElement).disabled).toBe(true);
    fireEvent.change(days, { target: { value: '14' } });
    fireEvent.click(screen.getByRole('button', { name: 'Perpanjang 14 hari' }));
    await vi.waitFor(() =>
      expect(adminFetch).toHaveBeenCalledWith('/admin/tenants/t1/extend', { method: 'POST', body: { days: 14 } }),
    );
  });

  it('paket tanpa qr: toggle mengirim PATCH features', async () => {
    renderDetail(['kds'], false);
    fireEvent.click(await screen.findByRole('button', { name: 'Buka' }));
    const toggle = (await screen.findByRole('switch', { name: 'Aktifkan Meja & QR' })) as HTMLInputElement;
    expect(toggle.checked).toBe(false);
    expect(toggle.disabled).toBe(false);
    fireEvent.click(toggle);
    await vi.waitFor(() =>
      expect(adminFetch).toHaveBeenCalledWith('/admin/tenants/t1/features', { method: 'PATCH', body: { qr: true } }),
    );
  });

  it('paket yang sudah berisi qr: toggle menyala dan terkunci', async () => {
    renderDetail(['qr', 'kds'], false);
    fireEvent.click(await screen.findByRole('button', { name: 'Buka' }));
    const toggle = (await screen.findByRole('switch', { name: 'Aktifkan Meja & QR' })) as HTMLInputElement;
    expect(toggle.checked).toBe(true);
    expect(toggle.disabled).toBe(true);
    expect(screen.getByText('Sudah termasuk paket ini.')).toBeTruthy();
  });
});
