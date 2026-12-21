'use client';

import { useMutation, useQuery } from '@tanstack/react-query';

import { useAuth } from '@/components/providers/auth-provider';
import { apiFetch, getApiErrorMessage } from '@/lib/api';

/** Ganti usaha untuk pemilik/manajer dengan akun login: pemilih usaha di domain pusat tanpa login ulang, lalu PIN. */
export function SwitchTenantButton() {
  const { staff } = useAuth();
  const dashboard = staff?.role === 'OWNER' || staff?.role === 'MANAGER';
  const status = useQuery({
    queryKey: ['auth', 'me', 'account'],
    queryFn: () => apiFetch<{ linked: boolean }>('/auth/me/account'),
    enabled: dashboard,
    staleTime: 60_000,
  });
  const switchTenant = useMutation({
    mutationFn: () => apiFetch<{ redirectUrl: string }>('/auth/switch', { method: 'POST' }),
    onSuccess: (result) => window.location.assign(result.redirectUrl),
  });

  if (!dashboard || !status.data?.linked) return null;
  return (
    <>
      <button
        type="button"
        onClick={() => switchTenant.mutate()}
        disabled={switchTenant.isPending}
        data-testid="switch-tenant"
        aria-label="Ganti Usaha"
        className="flex items-center gap-1.5 whitespace-nowrap rounded-full border border-line bg-surface px-3.5 py-2 text-[13px] font-semibold text-[#4a3fa8] shadow-soft transition hover:border-[#cfc7f2] disabled:opacity-60"
      >
        <svg
          viewBox="0 0 24 24"
          aria-hidden="true"
          className="h-4 w-4"
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
        >
          <path d="M4 8h14l-3-3M20 16H6l3 3" />
        </svg>
        <span className="hidden sm:inline">{switchTenant.isPending ? 'Membuka…' : 'Ganti Usaha'}</span>
      </button>
      {switchTenant.isError && (
        <span role="alert" className="text-[10px] text-out">
          {getApiErrorMessage(switchTenant.error)}
        </span>
      )}
    </>
  );
}
