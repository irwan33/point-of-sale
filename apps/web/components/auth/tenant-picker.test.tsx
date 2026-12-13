import { cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { TenantPicker, type PickerTenant } from './tenant-picker';

const fetchMock = vi.fn();
const assign = vi.fn();
const json = (status: number, body: unknown) =>
  Promise.resolve({ ok: status < 400, status, json: async () => body });

const kopisore: PickerTenant = {
  slug: 'kopisore',
  name: 'Kopi Sore',
  logoUrl: null,
  outlets: 3,
  roles: [{ staffId: 'owner-1', role: 'OWNER' }],
};
const senja: PickerTenant = {
  slug: 'senja',
  name: 'Kopi Senja',
  logoUrl: null,
  outlets: 2,
  roles: [
    { staffId: 'owner-2', role: 'OWNER' },
    { staffId: 'manager-2', role: 'MANAGER' },
  ],
};

beforeEach(() => {
  fetchMock.mockReset();
  assign.mockReset();
  vi.stubGlobal('fetch', fetchMock);
  Object.defineProperty(window, 'location', { value: { assign }, writable: true });
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

async function typePin(pin: string) {
  for (const digit of pin) await userEvent.click(screen.getByRole('button', { name: digit }));
}
const step = () =>
  screen.getByTestId('login-steps').querySelector('[aria-current="step"]')?.textContent;

describe('pemilih usaha, peran, dan PIN', () => {
  it('satu usaha dengan satu peran langsung ke PIN, lalu mengirim usaha + peran + PIN dan membuka handoff', async () => {
    fetchMock.mockReturnValue(
      json(200, {
        data: { redirectUrl: 'http://kopisore.localhost:3000/api/v1/auth/handoff?code=x' },
      }),
    );
    render(<TenantPicker email="a@example.com" tenants={[kopisore]} />);
    expect(step()).toContain('PIN');
    await typePin('7395');
    await waitFor(() =>
      expect(assign).toHaveBeenCalledWith(
        'http://kopisore.localhost:3000/api/v1/auth/handoff?code=x',
      ),
    );
    const [url, init] = fetchMock.mock.calls[0]!;
    expect(url).toBe('/api/v1/auth/select-tenant');
    expect(JSON.parse(init.body)).toEqual({ tenant: 'kopisore', staffId: 'owner-1', pin: '7395' });
    expect(screen.getByTestId('pin-success').textContent).toContain('Membuka dashboard');
  });

  it('beberapa usaha: pilih usaha lalu peran, kembali ke pilihan usaha tanpa login ulang', async () => {
    render(<TenantPicker email={null} tenants={[kopisore, senja]} />);
    expect(step()).toContain('Usaha');
    await userEvent.click(screen.getByTestId('tenant-senja'));
    expect(step()).toContain('Peran');
    expect(screen.getByTestId('role-OWNER')).toBeTruthy();
    expect(screen.getByTestId('role-MANAGER')).toBeTruthy();
    await userEvent.click(screen.getByTestId('role-MANAGER'));
    expect(step()).toContain('PIN');
    expect(screen.getByTestId('selected-tenant').textContent).toContain('Manajer');
    await userEvent.click(screen.getByTestId('change-tenant'));
    expect(step()).toContain('Usaha');
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('memilih usaha dari parameter usaha= bila tersedia', () => {
    render(<TenantPicker email={null} tenants={[kopisore, senja]} preselect="kopisore" />);
    expect(step()).toContain('PIN');
    expect(screen.getByTestId('selected-tenant').textContent).toContain('Kopi Sore');
  });

  it('PIN salah menampilkan galat, mengosongkan PIN, dan mengizinkan coba lagi', async () => {
    fetchMock.mockReturnValueOnce(json(401, { error: { message: 'PIN salah. Coba lagi.' } }));
    render(<TenantPicker email={null} tenants={[kopisore]} />);
    await typePin('8406');
    await waitFor(() =>
      expect(screen.getByTestId('pin-error').textContent).toBe('PIN salah. Coba lagi.'),
    );
    expect(
      screen.getAllByTestId('pin-dot').every((dot) => dot.className.includes('bg-transparent')),
    ).toBe(true);
    fetchMock.mockReturnValueOnce(
      json(200, { data: { redirectUrl: 'http://kopisore.localhost:3000/x' } }),
    );
    await typePin('7395');
    await waitFor(() => expect(assign).toHaveBeenCalled());
  });

  it('akses yang dicabut (403) kembali ke pilihan usaha dengan pesan', async () => {
    fetchMock.mockReturnValue(
      json(403, { error: { message: 'Anda tidak memiliki akses ke usaha atau peran ini.' } }),
    );
    render(<TenantPicker email={null} tenants={[kopisore, senja]} preselect="kopisore" />);
    await typePin('7395');
    await waitFor(() => expect(step()).toContain('Usaha'));
    expect(screen.getByTestId('picker-error').textContent).toContain('tidak memiliki akses');
  });

  it('sesi pemilih kedaluwarsa menampilkan tautan kembali ke halaman masuk', async () => {
    fetchMock.mockReturnValue(
      json(401, { error: { message: 'Sesi pemilih usaha kedaluwarsa. Masuk lagi.' } }),
    );
    render(<TenantPicker email={null} tenants={[kopisore]} />);
    await typePin('7395');
    await waitFor(() => expect(screen.getByTestId('picker-expired')).toBeTruthy());
    expect(screen.getByTestId('picker-login-again').getAttribute('href')).toBe('/masuk');
  });

  it('tidak menyimpan PIN ke localStorage atau sessionStorage', async () => {
    fetchMock.mockReturnValue(json(401, { error: { message: 'PIN salah. Coba lagi.' } }));
    render(<TenantPicker email={null} tenants={[kopisore]} />);
    await typePin('7395');
    await waitFor(() => expect(fetchMock).toHaveBeenCalled());
    const stored =
      JSON.stringify({ ...window.localStorage }) + JSON.stringify({ ...window.sessionStorage });
    expect(stored).not.toContain('7395');
  });

  it('tombol Tambah usaha hanya untuk akun tanpa usaha dan bila pendaftaran mandiri aktif (selebihnya di Pengaturan)', () => {
    render(<TenantPicker email="pemilik@example.com" tenants={[]} />);
    expect(screen.queryByTestId('add-tenant')).toBeNull();
    cleanup();
    render(<TenantPicker email="pemilik@example.com" tenants={[kopisore]} canAddTenant />);
    expect(step()).toContain('PIN');
    expect(screen.queryByTestId('add-tenant')).toBeNull();
    cleanup();
    render(<TenantPicker email="pemilik@example.com" tenants={[]} canAddTenant />);
    expect(screen.getByTestId('add-tenant').textContent).toBe('+ Tambah usaha');
  });

  it('Tambah usaha membuka langkah data usaha; sesi berakhir menampilkan masuk lagi', async () => {
    fetchMock.mockReturnValueOnce(json(200, { data: { redirectUrl: '/daftar/usaha' } }));
    render(<TenantPicker email={null} tenants={[]} canAddTenant />);
    await userEvent.click(screen.getByTestId('add-tenant'));
    await waitFor(() => expect(assign).toHaveBeenCalledWith('/daftar/usaha'));
    expect(fetchMock).toHaveBeenCalledWith(
      '/api/v1/public/register/add-tenant',
      expect.objectContaining({ method: 'POST' }),
    );
    cleanup();
    fetchMock.mockReturnValueOnce(json(401, { error: { message: 'Sesi berakhir.' } }));
    render(<TenantPicker email={null} tenants={[]} canAddTenant />);
    await userEvent.click(screen.getByTestId('add-tenant'));
    expect(await screen.findByTestId('picker-expired')).toBeTruthy();
  });
});
