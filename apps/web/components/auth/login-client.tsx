'use client';

import { useQuery } from '@tanstack/react-query';
import { Badge, Button, ErrorState, LoadingState } from '@pos/ui';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useMemo, useState } from 'react';

import { PinPad } from '@/components/auth/pin-pad';
import { useAuth } from '@/components/providers/auth-provider';
import { STAFF_ROLE_HOME } from '@pos/shared';
import { apiFetch, getApiErrorMessage } from '@/lib/api';
import { initials } from '@/lib/format';
import type { PublicStaff, PublicStoreResponse, StaffDto } from '@/lib/types';

export function LoginClient({ centralLoginHref }: { centralLoginHref: string | null }) {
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

  return (
    <main className="flex min-h-screen items-center justify-center bg-canvas p-4 sm:p-8">
      <div className="w-full max-w-md rounded-[22px] border border-line bg-surface p-6 shadow-sm sm:p-8">
        <div className="mb-4 flex items-center justify-between">
          <Link href="/">
            <Button variant="ghost" size="sm">
              ‹ Kembali
            </Button>
          </Link>
          {selectedStaff && <Badge tone="muted">{selectedStaff.roleLabel}</Badge>}
        </div>

        <div className="mb-5 text-center">
          <div className="mx-auto mb-3 flex h-12 w-12 items-center justify-center overflow-hidden rounded-full bg-gradient-to-b from-[#8b7ce8] to-action shadow-lift text-[14px] font-bold text-white">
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
                  className="flex items-center justify-between rounded-xl border border-line bg-surface shadow-soft px-4 py-3 text-left transition hover:border-action"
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
            <p className="mb-2 min-h-4 text-center text-[10px] text-out" role="alert">
              {locked ? `Coba lagi dalam ${lockSeconds} detik.` : error}
            </p>

            <PinPad value={pin} onChange={setPin} onComplete={(next) => void submit(next)} disabled={locked || submitting} />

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
          </>
        )}

        {centralLoginHref && (
          <div className="mt-6 border-t border-line pt-5 text-center" data-testid="central-login">
            {selectedStaff && (selectedStaff.role === 'CASHIER' || selectedStaff.role === 'KITCHEN') ? (
              <p className="text-[12px] text-muted" data-testid="pin-only-message">
                Kasir dan staf dapur masuk dengan PIN. Masuk dengan email hanya untuk pemilik dan manajer.
              </p>
            ) : (
              <>
                <a href={centralLoginHref} className="text-[12px] font-semibold text-ink underline">
                  Pemilik atau manajer: masuk dengan email
                </a>
              </>
            )}
          </div>
        )}
      </div>
    </main>
  );
}
