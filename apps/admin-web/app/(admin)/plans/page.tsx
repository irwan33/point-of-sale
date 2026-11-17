'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  FEATURE_CODES,
  FEATURE_LABELS,
  formatIDR,
  type FeatureCode,
  type PlanSummary,
} from '@pos/shared';
import {
  Badge,
  Button,
  EmptyState,
  ErrorState,
  Field,
  Input,
  LoadingState,
  PageHeader,
  SectionCard,
  Switch,
  useToast,
} from '@pos/ui';
import { useEffect, useState } from 'react';

import { adminFetch, getAdminErrorMessage } from '@/lib/api';

interface PlanDraft {
  price: string;
  maxOutlets: string;
  maxStaff: string;
  maxProducts: string;
  features: FeatureCode[];
}

function toDraft(plan: PlanSummary): PlanDraft {
  return {
    price: String(plan.price),
    maxOutlets: String(plan.maxOutlets),
    maxStaff: plan.maxStaff === null ? '' : String(plan.maxStaff),
    maxProducts: plan.maxProducts === null ? '' : String(plan.maxProducts),
    features: plan.features,
  };
}

function PlanCard({ plan }: { plan: PlanSummary }) {
  const queryClient = useQueryClient();
  const { toast } = useToast();
  const [draft, setDraft] = useState<PlanDraft>(() => toDraft(plan));

  useEffect(() => {
    setDraft(toDraft(plan));
  }, [plan]);

  const saveMutation = useMutation({
    mutationFn: async () => {
      await adminFetch<PlanSummary>(`/admin/plans/${plan.id}`, {
        method: 'PATCH',
        body: {
          price: Number(draft.price) || 0,
          maxOutlets: Number(draft.maxOutlets) || 1,
          maxStaff: draft.maxStaff === '' ? null : Number(draft.maxStaff) || 0,
          maxProducts: draft.maxProducts === '' ? null : Number(draft.maxProducts) || 0,
        },
      });

      return adminFetch<PlanSummary>(`/admin/plans/${plan.id}/features`, {
        method: 'PUT',
        body: { features: draft.features },
      });
    },
    onSuccess: (saved) => {
      toast(`Paket ${saved.name} disimpan.`, 'success');
      void queryClient.invalidateQueries({ queryKey: ['admin', 'plans'] });
      void queryClient.invalidateQueries({ queryKey: ['admin', 'tenants'] });
      void queryClient.invalidateQueries({ queryKey: ['admin', 'dashboard'] });
    },
    onError: (error) => toast(getAdminErrorMessage(error), 'error'),
  });

  function toggleFeature(code: FeatureCode) {
    setDraft((current) => ({
      ...current,
      features: current.features.includes(code)
        ? current.features.filter((item) => item !== code)
        : [...current.features, code],
    }));
  }

  return (
    <SectionCard
      title={`${plan.name} · ${formatIDR(Number(draft.price) || 0)}/bulan`}
      description={`${draft.maxOutlets || 1} outlet · ${
        draft.maxStaff || '∞'
      } staf · ${draft.maxProducts || '∞'} produk`}
      action={<Badge tone="muted">{plan.code}</Badge>}
    >
      <div className="grid grid-cols-2 gap-2">
        <Field label="Harga / bulan">
          <Input
            type="number"
            min={0}
            value={draft.price}
            onChange={(event) => setDraft((current) => ({ ...current, price: event.target.value }))}
          />
        </Field>
        <Field label="Maks. outlet">
          <Input
            type="number"
            min={1}
            value={draft.maxOutlets}
            onChange={(event) =>
              setDraft((current) => ({
                ...current,
                maxOutlets: event.target.value,
              }))
            }
          />
        </Field>
        <Field label="Maks. staf" hint="Kosongkan untuk tanpa batas">
          <Input
            type="number"
            min={0}
            value={draft.maxStaff}
            placeholder="∞"
            onChange={(event) =>
              setDraft((current) => ({
                ...current,
                maxStaff: event.target.value,
              }))
            }
          />
        </Field>
        <Field label="Maks. produk" hint="Kosongkan untuk tanpa batas">
          <Input
            type="number"
            min={0}
            value={draft.maxProducts}
            placeholder="∞"
            onChange={(event) =>
              setDraft((current) => ({
                ...current,
                maxProducts: event.target.value,
              }))
            }
          />
        </Field>
      </div>

      <div className="mt-3 space-y-1.5">
        <b className="block text-[10px] font-semibold text-muted">Fitur</b>
        {FEATURE_CODES.map((code) => (
          <div
            key={code}
            className="flex items-center justify-between border-b border-[#f0f0ee] py-1.5 text-[11px] last:border-0"
          >
            <span>{FEATURE_LABELS[code]}</span>
            <Switch
              checked={draft.features.includes(code)}
              onChange={() => toggleFeature(code)}
              aria-label={`Fitur ${FEATURE_LABELS[code]} pada paket ${plan.name}`}
            />
          </div>
        ))}
      </div>

      <Button
        variant="dark"
        size="sm"
        className="mt-3 w-full"
        onClick={() => saveMutation.mutate()}
        disabled={saveMutation.isPending}
      >
        Simpan paket
      </Button>
    </SectionCard>
  );
}

export default function AdminPlansPage() {
  const plansQuery = useQuery({
    queryKey: ['admin', 'plans'],
    queryFn: () => adminFetch<PlanSummary[]>('/admin/plans'),
  });

  if (plansQuery.isLoading) {
    return <LoadingState label="Memuat paket..." />;
  }

  if (plansQuery.isError) {
    return (
      <ErrorState
        description={getAdminErrorMessage(plansQuery.error)}
        action={
          <Button size="sm" onClick={() => void plansQuery.refetch()}>
            Coba lagi
          </Button>
        }
      />
    );
  }

  const plans = plansQuery.data ?? [];

  return (
    <div>
      <PageHeader
        title="Paket & fitur"
        description="Harga, batas, dan fitur paket langsung memengaruhi entitlement tenant."
      />

      {plans.length === 0 ? (
        <EmptyState title="Belum ada paket" />
      ) : (
        <div className="grid gap-3 lg:grid-cols-3">
          {plans.map((plan) => (
            <PlanCard key={plan.id} plan={plan} />
          ))}
        </div>
      )}

      <p className="mt-3 text-[10px] leading-relaxed text-muted">
        Batas staf dan produk dihitung total per tenant, bukan per outlet. Perubahan paket berlaku
        untuk tenant baru maupun tenant yang sudah ada setelah cache entitlement diperbarui.
      </p>
    </div>
  );
}
