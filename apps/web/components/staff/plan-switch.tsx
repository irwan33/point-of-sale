'use client';

import { useMutation, useQueryClient } from '@tanstack/react-query';
import { PLAN_CATALOG_BY_CODE, SIGNUP_PLAN_CODES, formatIDR, type Entitlements, type PlanCatalogEntry } from '@pos/shared';
import { Button, useToast } from '@pos/ui';

import { apiFetch, getApiErrorMessage } from '@/lib/api';
import { useEntitlements } from '@/lib/entitlements';

/** Ganti paket Basic <-> Expert oleh pemilik: berlaku segera, tanpa prorata, data tidak dihapus. */
export function PlanSwitch() {
  const queryClient = useQueryClient();
  const { toast } = useToast();
  const current = useEntitlements().data?.plan.code;
  const mutation = useMutation({
    mutationFn: (plan: string) => apiFetch<Entitlements>('/billing/plan', { method: 'POST', body: { plan } }),
    onSuccess: (entitlements) => {
      toast(`Paket diganti ke ${entitlements.plan.name}. Berlaku sekarang.`, 'success');
      void queryClient.invalidateQueries();
    },
    onError: (error) => toast(getApiErrorMessage(error), 'error'),
  });

  if (!current || !(SIGNUP_PLAN_CODES as readonly string[]).includes(current)) return null;
  const targets = SIGNUP_PLAN_CODES.filter((code) => code !== current);

  return (
    <div className="mt-3 rounded-lg border border-line p-2.5" data-testid="plan-switch">
      {targets.map((code) => {
        const plan: PlanCatalogEntry = PLAN_CATALOG_BY_CODE[code];
        return (
          <div key={code} className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-[11px] text-muted">
              {plan.displayName} · {formatIDR(plan.price)}/bulan per usaha
            </span>
            <Button size="sm" onClick={() => mutation.mutate(code)} disabled={mutation.isPending}>
              Ganti ke {plan.displayName}
            </Button>
          </div>
        );
      })}
      <p className="mt-1.5 text-[10px] text-muted">
        Berlaku segera tanpa prorata. Turun paket tidak menghapus data; modul di luar paket hanya disembunyikan.
      </p>
    </div>
  );
}
