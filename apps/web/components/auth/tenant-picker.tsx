'use client';

import { Badge, Button } from '@pos/ui';
import { useState } from 'react';

import { LoginSteps } from '@/components/auth/login-steps';
import { PinPad } from '@/components/auth/pin-pad';
import { initials } from '@/lib/format';

export type DashboardRole = 'OWNER' | 'MANAGER' | 'CASHIER' | 'KITCHEN';
export type PickerTenant = {
  slug: string;
  name: string;
  logoUrl: string | null;
  outlets: number;
  roles: Array<{ staffId: string; role: DashboardRole }>;
};

export const ROLE_LABELS: Record<DashboardRole, { label: string; description: string }> = {
  OWNER: { label: 'Pemilik', description: 'Akses penuh: keuangan, staf, paket, dan pengaturan.' },
  MANAGER: { label: 'Manajer', description: 'Operasional harian, produk, stok, dan laporan.' },
  CASHIER: { label: 'Kasir', description: 'Membuat pesanan dan menerima pembayaran.' },
  KITCHEN: { label: 'Dapur', description: 'Mengubah status persiapan pesanan.' },
};

function TenantLogo({ tenant }: { tenant: PickerTenant }) {
  return (
    <span className="flex h-10 w-10 shrink-0 items-center justify-center overflow-hidden rounded-full bg-gradient-to-b from-[#8b7ce8] to-action shadow-lift text-[12px] font-bold text-white">
      {tenant.logoUrl ? (
        <img src={tenant.logoUrl} alt="" className="h-full w-full object-cover" />
      ) : (
        initials(tenant.name)
      )}
    </span>
  );
}

/**
 * Pemilih usaha -> peran -> PIN untuk pemilik/manajer setelah login akun. Pilihan hanya di state memori;
 * server memverifikasi ulang keanggotaan, peran, dan PIN saat dikirim, jadi tombol kembali tidak bisa melewati PIN.
 */
export function TenantPicker(props: {
  email: string | null;
  tenants: PickerTenant[];
  preselect?: string;
  current?: string;
  expired?: boolean;
  canAddTenant?: boolean;
}) {
  const initialTenant =
    props.tenants.find((tenant) => tenant.slug === props.preselect) ??
    (props.tenants.length === 1 ? props.tenants[0] : undefined);
  const [tenant, setTenant] = useState<PickerTenant | undefined>(initialTenant);
  const [staffId, setStaffId] = useState<string | undefined>(
    initialTenant?.roles.length === 1 ? initialTenant.roles[0]!.staffId : undefined,
  );
  const [pin, setPin] = useState('');
  const [error, setError] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [done, setDone] = useState(false);
  const [expired, setExpired] = useState(Boolean(props.expired));

  const [adding, setAdding] = useState(false);
  const [addError, setAddError] = useState('');

  async function addTenant() {
    setAdding(true);
    setAddError('');
    try {
      const response = await fetch('/api/v1/public/register/add-tenant', {
        method: 'POST',
        headers: { accept: 'application/json' },
      });
      const body = (await response.json().catch(() => ({}))) as {
        data?: { redirectUrl?: string };
        error?: { message?: string };
      };
      if (response.ok && body.data?.redirectUrl) {
        window.location.assign(body.data.redirectUrl);
        return;
      }
      if (response.status === 401) setExpired(true);
      else setAddError(body.error?.message ?? 'Tidak dapat menambah usaha. Coba lagi.');
    } catch {
      setAddError('Tidak dapat menghubungi server. Coba lagi.');
    }
    setAdding(false);
  }

  const role = tenant?.roles.find((item) => item.staffId === staffId);
  const step = !tenant ? 'Usaha' : !role ? 'Peran' : 'PIN';

  function chooseTenant(next: PickerTenant | undefined) {
    setTenant(next);
    setStaffId(next?.roles.length === 1 ? next.roles[0]!.staffId : undefined);
    setPin('');
    setError('');
  }

  async function submit(nextPin: string) {
    if (!tenant || !role || submitting) return;
    setSubmitting(true);
    setError('');
    try {
      const response = await fetch('/api/v1/auth/select-tenant', {
        method: 'POST',
        headers: { 'content-type': 'application/json', accept: 'application/json' },
        body: JSON.stringify({ tenant: tenant.slug, staffId: role.staffId, pin: nextPin }),
      });
      const body = (await response.json().catch(() => ({}))) as {
        data?: { redirectUrl?: string };
        error?: { message?: string };
      };
      if (response.ok && body.data?.redirectUrl) {
        setDone(true);
        window.location.assign(body.data.redirectUrl);
        return;
      }
      const message = body.error?.message ?? 'Masuk gagal. Coba lagi.';
      setPin('');
      if (response.status === 401 && message.includes('kedaluwarsa')) {
        setExpired(true);
      } else if (response.status === 403) {
        // Akses berubah sejak daftar dimuat (staf dinonaktifkan, tenant ditangguhkan): pilih ulang.
        chooseTenant(undefined);
        setError(message);
      } else {
        setError(message);
      }
    } catch {
      setPin('');
      setError('Tidak dapat menghubungi server. Coba lagi.');
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <main className="flex min-h-screen items-center justify-center bg-canvas p-4 sm:p-8">
      <div className="w-full max-w-md rounded-[22px] border border-line bg-surface p-6 shadow-sm sm:p-8">
        <LoginSteps current={expired ? 'Akun' : step} />

        {expired ? (
          <div role="alert" data-testid="picker-expired" className="text-center">
            <h1 className="mb-2 text-[19px] font-bold text-ink">Sesi berakhir</h1>
            <p className="mb-4 text-[12px] text-muted">
              Sesi pemilihan usaha sudah kedaluwarsa. Masuk lagi.
            </p>
            <a
              href="/masuk"
              className="text-[12px] font-semibold text-ink underline"
              data-testid="picker-login-again"
            >
              Kembali ke halaman masuk
            </a>
          </div>
        ) : props.tenants.length === 0 ? (
          <div role="alert" data-testid="picker-empty" className="text-center">
            <h1 className="mb-2 text-[19px] font-bold text-ink">Belum ada akses usaha</h1>
            <p className="text-[12px] text-muted">
              Akun {props.email ?? 'ini'} belum memiliki akses ke usaha aktif
              mana pun. Minta undangan dari pemilik usaha
              {props.canAddTenant ? ', atau tambah usaha Anda sendiri' : ''}.
            </p>
          </div>
        ) : step === 'Usaha' ? (
          <>
            <div className="mb-4 text-center">
              <h1 className="text-[21px] font-bold tracking-tight text-ink">Pilih usaha</h1>
              {props.email && (
                <p className="mt-1 text-[11px] text-muted" data-testid="picker-email">
                  {props.email}
                </p>
              )}
            </div>
            {error && (
              <p
                role="alert"
                className="mb-3 text-center text-[11px] text-out"
                data-testid="picker-error"
              >
                {error}
              </p>
            )}
            <ul data-testid="tenant-list" className="grid gap-2">
              {props.tenants.map((item) => (
                <li key={item.slug}>
                  <button
                    type="button"
                    onClick={() => chooseTenant(item)}
                    data-testid={`tenant-${item.slug}`}
                    className="flex w-full items-center gap-3 rounded-xl border border-line bg-surface shadow-soft px-4 py-3 text-left transition hover:border-action"
                  >
                    <TenantLogo tenant={item} />
                    <span className="min-w-0 flex-1">
                      <b className="block truncate text-[13px] text-ink">{item.name}</b>
                      <span className="text-[10px] text-muted">
                        {item.roles.map((entry) => ROLE_LABELS[entry.role].label).join(', ')} ·{' '}
                        {item.outlets} outlet
                      </span>
                    </span>
                    {props.current === item.slug && <Badge tone="muted">Saat ini</Badge>}
                    <span className="text-[16px] text-faint" aria-hidden="true">
                      →
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          </>
        ) : (
          <>
            <div
              className="mb-4 flex items-center gap-3 rounded-xl border border-line bg-soft px-3 py-2"
              data-testid="selected-tenant"
            >
              <TenantLogo tenant={tenant!} />
              <span className="min-w-0 flex-1">
                <b className="block truncate text-[13px] text-ink">{tenant!.name}</b>
                <span className="text-[10px] text-muted">
                  {role ? ROLE_LABELS[role.role].label : `${tenant!.outlets} outlet`}
                </span>
              </span>
              {props.tenants.length > 1 && (
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() => chooseTenant(undefined)}
                  data-testid="change-tenant"
                >
                  Ganti
                </Button>
              )}
            </div>

            {step === 'Peran' ? (
              <>
                <h1 className="mb-3 text-center text-[19px] font-bold text-ink">Pilih peran</h1>
                <div className="grid gap-2">
                  {tenant!.roles.map((item) => (
                    <button
                      key={item.staffId}
                      type="button"
                      onClick={() => {
                        setStaffId(item.staffId);
                        setError('');
                      }}
                      data-testid={`role-${item.role}`}
                      className="rounded-xl border border-line bg-surface shadow-soft px-4 py-3 text-left transition hover:border-action"
                    >
                      <b className="block text-[13px] text-ink">{ROLE_LABELS[item.role].label}</b>
                      <span className="text-[10px] text-muted">
                        {ROLE_LABELS[item.role].description}
                      </span>
                    </button>
                  ))}
                </div>
              </>
            ) : (
              <>
                <h1 className="mb-1 text-center text-[19px] font-bold text-ink">Masukkan PIN</h1>
                <p className="mb-4 text-center text-[11px] text-muted">
                  PIN 4 digit akun Anda di usaha ini.
                </p>
                <p
                  className="mb-2 min-h-4 text-center text-[10px] text-out"
                  role="alert"
                  data-testid="pin-error"
                >
                  {done ? '' : error}
                </p>
                {done ? (
                  <p
                    className="text-center text-[12px] text-ink"
                    role="status"
                    data-testid="pin-success"
                  >
                    PIN benar. Membuka dashboard…
                  </p>
                ) : (
                  <PinPad
                    value={pin}
                    onChange={setPin}
                    onComplete={(next) => void submit(next)}
                    disabled={submitting}
                  />
                )}
                {submitting && !done && (
                  <p className="mt-3 text-center text-[11px] text-muted" role="status">
                    Memeriksa PIN…
                  </p>
                )}
                {tenant!.roles.length > 1 && !done && (
                  <div className="mt-4 flex justify-center">
                    <Button
                      variant="ghost"
                      size="sm"
                      onClick={() => {
                        setStaffId(undefined);
                        setPin('');
                        setError('');
                      }}
                    >
                      ‹ Ganti peran
                    </Button>
                  </div>
                )}
                <p className="mt-4 text-center text-[10px] text-faint">
                  Lupa PIN? Manajer: minta pemilik mengatur ulang PIN di menu Staf. Pemilik: hubungi
                  admin UbyKasir.
                </p>
              </>
            )}
          </>
        )}

        {/* Tambah usaha pindah ke Pengaturan (pemilik); di sini hanya untuk akun yang belum punya usaha. */}
        {!expired && props.canAddTenant && props.tenants.length === 0 && (
          <div className="mt-6 border-t border-line pt-4 text-center">
            {addError && (
              <p role="alert" className="mb-2 text-[11px] text-out" data-testid="add-tenant-error">
                {addError}
              </p>
            )}
            <Button
              variant="ghost"
              className="w-full"
              onClick={addTenant}
              disabled={adding}
              data-testid="add-tenant"
            >
              {adding ? 'Membuka…' : '+ Tambah usaha'}
            </Button>
          </div>
        )}
      </div>
    </main>
  );
}
