'use client';

import { useQuery } from '@tanstack/react-query';
import { Badge, Button, ErrorState, LoadingState } from '@pos/ui';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useMemo, useState } from 'react';

import { GoogleButton } from '@/components/auth/google-button';
import { useAuth } from '@/components/providers/auth-provider';
import { STAFF_ROLE_HOME } from '@pos/shared';
import { apiFetch, getApiErrorMessage } from '@/lib/api';
import { initials } from '@/lib/format';
import type { PublicStaff, PublicStoreResponse, StaffDto } from '@/lib/types';

export function LoginClient({ googleHref }: { googleHref: string | null }) {
  const router = useRouter();
  const { login } = useAuth();
  const [selectedStaff, setSelectedStaff] = useState<PublicStaff | null>(null);
  const [pin, setPin] = useState('');
  const [error, setError] = useState('');
  const [tries, setTries] = useState(0);
  const [lockUntil, setLockUntil] = useState(0);
  const [now, setNow] = useState(Date.now());
  const [submitting, setSubmitting] = useState(false);

  const staffQuery = useQuery({
    queryKey: ['public-staff'],
    queryFn: () => apiFetch<PublicStaff[]>('/public/staff', { token: null }),
    staleTime: 30_000,
  });

  const storeQuery = useQuery({
    queryKey: ['public-store'],
    queryFn: () => apiFetch<PublicStoreResponse>('/public/store', { token: null }),
    staleTime: 30_000,
  });

  useEffect(() => {
    if (lockUntil <= Date.now()) {
      return;
    }

    const timer = window.setInterval(() => setNow(Date.now()), 500);
    return () => window.clearInterval(timer);
  }, [lockUntil]);

  const locked = lockUntil > now;
  const lockSeconds = locked ? Math.ceil((lockUntil - now) / 1000) : 0;

  const store = storeQuery.data?.store;
  const brandName = store?.name ?? 'Kopi Sore';

  const staffList = useMemo(() => staffQuery.data ?? [], [staffQuery.data]);

  async function submit(nextPin: string) {
    if (!selectedStaff || locked || submitting) {
      return;
    }

    setSubmitting(true);
    setError('');

    try {
      const staff = await login(selectedStaff.id, nextPin);
      redirectToHome(staff);
    } catch (loginError) {
      const nextTries = tries + 1;
      setTries(nextTries);
      setPin('');
      setError(getApiErrorMessage(loginError));

      if (nextTries >= 3) {
        setTries(0);
        setLockUntil(Date.now() + 15_000);
        setError('Terlalu banyak percobaan. Coba lagi sebentar lagi.');
      }
    } finally {
      setSubmitting(false);
    }
  }

  function redirectToHome(staff: StaffDto) {
    const home = STAFF_ROLE_HOME[staff.role];
    router.replace(`/app/${home}`);
  }

  function pressKey(key: string) {
    if (!selectedStaff || locked) {
      return;
    }

    if (key === '⌫') {
      setPin((current) => current.slice(0, -1));
      return;
    }

    if (pin.length >= 4) {
      return;
    }

    const next = `${pin}${key}`;
    setPin(next);

    if (next.length === 4) {
      void submit(next);
    }
  }

  return (
    <main className="flex min-h-screen items-center justify-center bg-canvas p-4 sm:p-8">
      <div className="w-full max-w-md rounded-[22px] border border-[#ececea] bg-surface p-6 shadow-sm sm:p-8">
        <div className="mb-4 flex items-center justify-between">
          <Link href="/">
            <Button variant="ghost" size="sm">
              ‹ Kembali
            </Button>
          </Link>
          {selectedStaff && <Badge tone="muted">{selectedStaff.roleLabel}</Badge>}
        </div>

        <div className="mb-5 text-center">
          <div className="mx-auto mb-3 flex h-12 w-12 items-center justify-center overflow-hidden rounded-full bg-action text-[14px] font-bold text-white">
            {store?.logoUrl ? (
              <img src={store.logoUrl} alt="" className="h-full w-full object-cover" />
            ) : (
              initials(brandName)
            )}
          </div>
          <h1 className="text-[21px] font-bold tracking-tight text-ink">
            {selectedStaff ? selectedStaff.name : 'Masuk sebagai staf'}
          </h1>
          <p className="mt-1 text-[11px] text-muted">
            {selectedStaff ? 'Masukkan PIN 4 digit.' : 'Pilih nama Anda untuk masuk.'}
          </p>
        </div>

        {!selectedStaff && (
          <>
            {staffQuery.isLoading && <LoadingState label="Memuat staf..." />}
            {staffQuery.isError && (
              <ErrorState
                description={getApiErrorMessage(staffQuery.error)}
                action={
                  <Button size="sm" onClick={() => void staffQuery.refetch()}>
                    Coba lagi
                  </Button>
                }
              />
            )}
            {!staffQuery.isLoading && !staffQuery.isError && staffList.length === 0 && (
              <div className="rounded-lg border border-line bg-soft p-4 text-center text-[11px] text-muted">
                Belum ada akun staf aktif.
              </div>
            )}

            <div className="grid gap-2">
              {staffList.map((staff) => (
                <button
                  key={staff.id}
                  type="button"
                  onClick={() => {
                    setSelectedStaff(staff);
                    setError('');
                    setPin('');
                  }}
                  className="flex items-center justify-between rounded-xl border border-line bg-surface px-4 py-3 text-left transition hover:border-action"
                >
                  <span>
                    <b className="block text-[13px] text-ink">{staff.name}</b>
                    <span className="text-[10px] text-muted">{staff.roleLabel}</span>
                  </span>
                  <span className="text-[16px] text-faint">→</span>
                </button>
              ))}
            </div>
          </>
        )}

        {selectedStaff && (
          <>
            <div className="mb-3 flex justify-center gap-3">
              {[0, 1, 2, 3].map((index) => (
                <span
                  key={index}
                  className={`h-3 w-3 rounded-full border ${
                    index < pin.length ? 'border-action bg-action' : 'border-[#bbb] bg-transparent'
                  }`}
                />
              ))}
            </div>

            <p className="mb-2 min-h-4 text-center text-[10px] text-out">
              {locked ? `Coba lagi dalam ${lockSeconds} detik.` : error}
            </p>

            <div className="mx-auto grid max-w-[260px] grid-cols-3 gap-2">
              {['1', '2', '3', '4', '5', '6', '7', '8', '9', '', '0', '⌫'].map((key, index) =>
                key === '' ? (
                  <span key={`empty-${index}`} />
                ) : (
                  <button
                    key={key}
                    type="button"
                    onClick={() => pressKey(key)}
                    disabled={locked || submitting}
                    className="h-[50px] rounded-xl border border-line bg-surface text-[16px] font-semibold text-ink transition hover:border-action disabled:cursor-not-allowed disabled:opacity-40"
                  >
                    {key}
                  </button>
                ),
              )}
            </div>

            <div className="mt-4 flex justify-center">
              <Button
                variant="ghost"
                size="sm"
                onClick={() => {
                  setSelectedStaff(null);
                  setPin('');
                  setError('');
                }}
              >
                ‹ Ganti staf
              </Button>
            </div>

            <p className="mt-4 text-center text-[10px] text-faint">
              PIN awal semua akun demo adalah 1234.
            </p>
          </>
        )}

        {googleHref && (
          <div className="mt-6 border-t border-[#ececea] pt-5 text-center" data-testid="google-login">
            {selectedStaff && (selectedStaff.role === 'CASHIER' || selectedStaff.role === 'KITCHEN') ? (
              <p className="text-[12px] text-muted" data-testid="pin-only-message">
                Kasir dan staf dapur masuk dengan PIN. Masuk dengan Google hanya untuk pemilik dan manajer.
              </p>
            ) : (
              <>
                <p className="mb-3 text-[11px] text-muted">Pemilik atau manajer dapat masuk dengan Google.</p>
                <GoogleButton href={googleHref} />
              </>
            )}
          </div>
        )}
      </div>
    </main>
  );
}
