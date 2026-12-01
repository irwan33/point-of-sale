'use client';

import { Button } from '@pos/ui';
import { useMutation, useQuery } from '@tanstack/react-query';

import { useAuth } from '@/components/providers/auth-provider';
import { apiFetch, getApiErrorMessage } from '@/lib/api';

/** Ganti usaha untuk pemilik/manajer bertaut Google: pemilih usaha di domain pusat tanpa login Google ulang, lalu PIN. */
export function SwitchTenantButton() {
  const { staff } = useAuth();
  const dashboard = staff?.role === 'OWNER' || staff?.role === 'MANAGER';
  const status = useQuery({
    queryKey: ['auth', 'me', 'google'],
    queryFn: () => apiFetch<{ linked: boolean }>('/auth/me/google'),
    enabled: dashboard,
    staleTime: 60_000,
  });
  const switchTenant = useMutation({
    mutationFn: () => apiFetch<{ redirectUrl: string }>('/auth/google/switch', { method: 'POST' }),
    onSuccess: (result) => window.location.assign(result.redirectUrl),
  });

  if (!dashboard || !status.data?.linked) return null;
  return (
    <>
      <Button
        variant="ghost"
        size="sm"
        onClick={() => switchTenant.mutate()}
        disabled={switchTenant.isPending}
        data-testid="switch-tenant"
      >
        {switchTenant.isPending ? 'Membuka…' : 'Ganti usaha'}
      </Button>
      {switchTenant.isError && (
        <span role="alert" className="text-[10px] text-out">
          {getApiErrorMessage(switchTenant.error)}
        </span>
      )}
    </>
  );
}
