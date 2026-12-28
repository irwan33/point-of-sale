'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  FEATURE_LABELS,
  TENANT_STATUSES,
  TENANT_STATUS_LABELS,
  formatIDR,
  type FeatureCode,
  type PlanLimitDetails,
  type PlanSummary,
  type TenantStatus,
  type TenantSummary,
} from '@pos/shared';
import {
  Badge,
  Button,
  EmptyState,
  ErrorState,
  Field,
  Input,
  LoadingState,
  Modal,
  PageHeader,
  Select,
  Switch,
  Table,
  Td,
  Th,
  Tr,
  useToast,
} from '@pos/ui';
import { useEffect, useState } from 'react';

import { AdminApiError, adminFetch, getAdminErrorMessage } from '@/lib/api';
import { useDebouncedValue } from '@/lib/use-debounced-value';
import { formatDate, tenantStatusTone } from '@/lib/format';
import type { TenantDetailResponse } from '@/lib/types';

type StatusFilter = '' | TenantStatus;

interface CreateForm {
  name: string;
  slug: string;
  ownerName: string;
  ownerEmail: string;
  planId: string;
  trialDays: string;
}

function slugFromName(value: string): string {
  return value
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .replace(/-+/g, '-')
    .slice(0, 63)
    .replace(/^-+|-+$/g, '');
}

const emptyCreate: CreateForm = {
  name: '',
  slug: '',
  ownerName: '',
  ownerEmail: '',
  planId: '',
  trialDays: '14',
};

export default function AdminTenantsPage() {
  const queryClient = useQueryClient();
  const { toast } = useToast();
  const [q, setQ] = useState('');
  const debouncedQ = useDebouncedValue(q);
  const [status, setStatus] = useState<StatusFilter>('');
  const [planId, setPlanId] = useState('');
  const [createOpen, setCreateOpen] = useState(false);
  const [createForm, setCreateForm] = useState<CreateForm>(emptyCreate);
  const [detailId, setDetailId] = useState<string | null>(null);
  const [selectedPlanId, setSelectedPlanId] = useState('');
  const [detailError, setDetailError] = useState('');
  const [createdTenant, setCreatedTenant] = useState<
    (TenantSummary & { ownerSetupUrl?: string }) | null
  >(null);
  const [slugTouched, setSlugTouched] = useState(false);
  const [ownerSetupLink, setOwnerSetupLink] = useState('');
  const [infoId, setInfoId] = useState<string | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<TenantSummary | null>(null);
  const [confirmSlug, setConfirmSlug] = useState('');
  const [extendDays, setExtendDays] = useState('30');
  const days = Number(extendDays);
  const daysValid = Number.isInteger(days) && days >= 1 && days <= 365;

  const plansQuery = useQuery({
    queryKey: ['admin', 'plans'],
    queryFn: () => adminFetch<PlanSummary[]>('/admin/plans'),
  });

  const tenantsQuery = useQuery({
    queryKey: ['admin', 'tenants', debouncedQ, status, planId],
    queryFn: () => {
      const params = new URLSearchParams({ limit: '100' });
      if (debouncedQ) params.set('q', debouncedQ);
      if (status) params.set('status', status);
      if (planId) params.set('planId', planId);
      return adminFetch<TenantSummary[]>(`/admin/tenants?${params.toString()}`);
    },
  });

  const detailQuery = useQuery({
    queryKey: ['admin', 'tenant', detailId],
    queryFn: () => adminFetch<TenantDetailResponse>(`/admin/tenants/${detailId}`),
    enabled: Boolean(detailId),
  });

  const infoQuery = useQuery({
    queryKey: ['admin', 'tenant', infoId],
    queryFn: () => adminFetch<TenantDetailResponse>(`/admin/tenants/${infoId}`),
    enabled: Boolean(infoId),
  });

  const deleteMutation = useMutation({
    mutationFn: (tenant: TenantSummary) =>
      adminFetch<{ id: string }>(`/admin/tenants/${tenant.id}`, {
        method: 'DELETE',
        body: { confirmSlug: confirmSlug.trim() },
      }),
    onSuccess: (_result, tenant) => {
      toast(`Tenant ${tenant.name} dihapus.`, 'success');
      setDeleteTarget(null);
      queryClient.removeQueries({ queryKey: ['admin', 'tenant', tenant.id] });
      invalidate();
    },
    onError: (error) => toast(getAdminErrorMessage(error), 'error'),
  });

  const plans = plansQuery.data ?? [];
  const tenants = tenantsQuery.data ?? [];

  useEffect(() => {
    const plan = detailQuery.data?.tenant.plan;
    if (plan) {
      setSelectedPlanId(plan.id);
    }
  }, [detailQuery.data?.tenant.plan]);

  function invalidate(tenantId?: string) {
    void queryClient.invalidateQueries({ queryKey: ['admin', 'tenants'] });
    void queryClient.invalidateQueries({ queryKey: ['admin', 'dashboard'] });
    if (tenantId) {
      void queryClient.invalidateQueries({
        queryKey: ['admin', 'tenant', tenantId],
      });
    }
  }

  const createMutation = useMutation({
    mutationFn: async () =>
      adminFetch<TenantSummary & { ownerSetupUrl?: string }>('/admin/tenants', {
        method: 'POST',
        body: {
          name: createForm.name,
          slug: createForm.slug,
          ownerName: createForm.ownerName,
          ...(createForm.ownerEmail.trim() ? { ownerEmail: createForm.ownerEmail.trim() } : {}),
          planId: createForm.planId,
          trialDays: Number(createForm.trialDays) || 14,
        },
      }),
    onSuccess: (tenant) => {
      toast(`Tenant ${tenant.name} dibuat.`, 'success');
      setCreatedTenant(tenant);
      setCreateOpen(false);
      setCreateForm(emptyCreate);
      invalidate(tenant.id);
    },
    onError: (error) => toast(getAdminErrorMessage(error), 'error'),
  });

  const qrAddonMutation = useMutation({
    mutationFn: (qr: boolean) =>
      adminFetch<TenantSummary>(`/admin/tenants/${detailId}/features`, { method: 'PATCH', body: { qr } }),
    onSuccess: (_data, qr) => {
      toast(qr ? 'Meja & QR diaktifkan.' : 'Meja & QR dimatikan.', 'success');
      invalidate(detailId ?? undefined);
    },
    onError: (error) => toast(getAdminErrorMessage(error), 'error'),
  });

  const planMutation = useMutation({
    mutationFn: async () => {
      if (!detailId) {
        throw new Error('Tenant tidak ditemukan.');
      }
      return adminFetch<TenantSummary>(`/admin/tenants/${detailId}/plan`, {
        method: 'PATCH',
        body: { planId: selectedPlanId },
      });
    },
    onSuccess: () => {
      toast('Paket tenant diperbarui.', 'success');
      setDetailError('');
      invalidate(detailId ?? undefined);
    },
    onError: (error) => {
      if (error instanceof AdminApiError && error.code === 'batas_paket_tercapai') {
        const details = error.details as PlanLimitDetails;
        setDetailError(
          details?.violations
            .map(
              (violation) => `${violation.resource}: ${violation.usage}/${violation.limit ?? '∞'}`,
            )
            .join(' · ') || error.message,
        );
        toast('Downgrade diblokir oleh batas paket.', 'error');
      } else {
        setDetailError(getAdminErrorMessage(error));
        toast(getAdminErrorMessage(error), 'error');
      }
    },
  });

  const setupLinkMutation = useMutation({
    mutationFn: async () => {
      if (!detailId) throw new Error('Tenant tidak ditemukan.');
      return adminFetch<{ ownerSetupUrl: string; expiresAt: string }>(
        `/admin/tenants/${detailId}/owner-setup-link`,
        { method: 'POST' },
      );
    },
    onSuccess: (result) => {
      setOwnerSetupLink(result.ownerSetupUrl);
      toast('Tautan setup OWNER dibuat.', 'success');
    },
    onError: (error) => toast(getAdminErrorMessage(error), 'error'),
  });

  const extendMutation = useMutation({
    mutationFn: async () => {
      if (!detailId) {
        throw new Error('Tenant tidak ditemukan.');
      }
      return adminFetch<TenantSummary>(`/admin/tenants/${detailId}/extend`, {
        method: 'POST',
        body: { days },
      });
    },
    onSuccess: () => {
      toast(`Masa aktif diperpanjang ${days} hari.`, 'success');
      invalidate(detailId ?? undefined);
    },
    onError: (error) => toast(getAdminErrorMessage(error), 'error'),
  });

  const statusMutation = useMutation({
    mutationFn: async (nextStatus: TenantStatus) => {
      if (!detailId) {
        throw new Error('Tenant tidak ditemukan.');
      }
      return adminFetch<TenantSummary>(`/admin/tenants/${detailId}/status`, {
        method: 'PATCH',
        body: { status: nextStatus, reason: 'Diubah dari dashboard admin' },
      });
    },
    onSuccess: () => {
      toast('Status tenant diperbarui.', 'success');
      invalidate(detailId ?? undefined);
    },
    onError: (error) => toast(getAdminErrorMessage(error), 'error'),
  });

  function openCreate() {
    setCreateForm({
      ...emptyCreate,
      // Bawaan Expert (kode USAHA), sama dengan paket lengkap pendaftaran mandiri.
      planId: (plans.find((plan) => plan.code === 'USAHA') ?? plans[0])?.id ?? '',
    });
    setSlugTouched(false);
    setCreateOpen(true);
  }

  const detail = detailQuery.data;
  const detailTenant = detail?.tenant;
  const entitlements = detail?.entitlements;

  return (
    <div>
      <PageHeader
        title="Tenant"
        description="Kelola tenant, paket, langganan, dan status akses."
        actions={
          <>
            <Button size="sm" onClick={() => void tenantsQuery.refetch()}>
              Muat ulang
            </Button>
            <Button size="sm" variant="dark" onClick={openCreate}>
              + Tenant baru
            </Button>
          </>
        }
      />

      {createdTenant && (
        <div className="mb-3 rounded-xl border border-[#bfe0cf] bg-[#f4fbf6] p-3 text-[11px]">
          <b className="text-ok">Tenant {createdTenant.name} dibuat.</b>
          <div className="mt-1 space-y-1 text-muted">
            <div>
              URL tenant:{' '}
              <a href={createdTenant.subdomainUrl} className="font-semibold text-ink underline">
                {createdTenant.subdomainUrl}
              </a>{' '}
              · Status: <b className="text-ink">{createdTenant.status}</b> ·{' '}
              {createdTenant.ownerSetupPending ? 'OWNER belum setup PIN' : 'OWNER siap login'}
            </div>
            {createdTenant.ownerSetupUrl && (
              <div>
                Tautan setup PIN OWNER:{' '}
                <a href={createdTenant.ownerSetupUrl} className="font-semibold text-ink underline">
                  {createdTenant.ownerSetupUrl}
                </a>
              </div>
            )}
            <div>DNS subdomain memakai wildcard domain produksi.</div>
          </div>
          <Button size="sm" variant="ghost" className="mt-2" onClick={() => setCreatedTenant(null)}>
            Tutup info
          </Button>
        </div>
      )}

      <div className="mb-3 flex flex-wrap items-center gap-2">
        <Input
          value={q}
          onChange={(event) => setQ(event.target.value)}
          placeholder="Cari tenant atau pemilik"
          className="max-w-[260px]"
          aria-label="Cari tenant"
        />
        <Select
          value={status}
          onChange={(event) => setStatus(event.target.value as StatusFilter)}
          className="w-auto"
          aria-label="Filter status"
        >
          <option value="">Semua status</option>
          {TENANT_STATUSES.map((item) => (
            <option key={item} value={item}>
              {TENANT_STATUS_LABELS[item]}
            </option>
          ))}
        </Select>
        <Select
          value={planId}
          onChange={(event) => setPlanId(event.target.value)}
          className="w-auto"
          aria-label="Filter paket"
        >
          <option value="">Semua paket</option>
          {plans.map((plan) => (
            <option key={plan.id} value={plan.id}>
              {plan.name}
            </option>
          ))}
        </Select>
        <span className="ml-auto text-[10px] text-muted">{tenants.length} tenant</span>
      </div>

      {tenantsQuery.isLoading && <LoadingState label="Memuat tenant..." />}
      {tenantsQuery.isError && (
        <ErrorState
          description={getAdminErrorMessage(tenantsQuery.error)}
          action={
            <Button size="sm" onClick={() => void tenantsQuery.refetch()}>
              Coba lagi
            </Button>
          }
        />
      )}
      {!tenantsQuery.isLoading && !tenantsQuery.isError && tenants.length === 0 && (
        <EmptyState
          title="Tidak ada tenant"
          description="Ubah filter atau tambahkan tenant baru."
        />
      )}

      {tenants.length > 0 && (
        <Table>
          <thead>
            <tr>
              <Th>Tenant</Th>
              <Th>Paket</Th>
              <Th>Status</Th>
              <Th>Berakhir</Th>
              <Th align="right">Pemakaian</Th>
              <Th />
            </tr>
          </thead>
          <tbody>
            {tenants.map((tenant) => (
              <Tr key={tenant.id}>
                <Td>
                  <b>{tenant.name}</b>
                  <div className="text-[10px] text-muted">
                    {tenant.ownerName || '-'} · {tenant.slug}
                  </div>
                </Td>
                <Td>
                  {tenant.plan.name}
                  <div className="text-[10px] text-muted">{formatIDR(tenant.plan.price)}/bln</div>
                </Td>
                <Td>
                  <Badge tone={tenantStatusTone(tenant.status)}>
                    {TENANT_STATUS_LABELS[tenant.status]}
                  </Badge>
                </Td>
                <Td>{formatDate(tenant.subscriptionEndsAt)}</Td>
                <Td align="right">
                  {tenant.usage.outlets} outlet · {tenant.usage.staff} staf ·{' '}
                  {tenant.usage.products} produk
                </Td>
                <Td align="right">
                  <div className="flex justify-end gap-1.5">
                    <Button size="sm" variant="ghost" onClick={() => setInfoId(tenant.id)}>
                      Info
                    </Button>
                    <Button
                      size="sm"
                      onClick={() => {
                        setDetailError('');
                        setOwnerSetupLink('');
                        setDetailId(tenant.id);
                      }}
                    >
                      Buka
                    </Button>
                    <Button
                      size="sm"
                      variant="danger"
                      onClick={() => {
                        setConfirmSlug('');
                        setDeleteTarget(tenant);
                      }}
                    >
                      Hapus
                    </Button>
                  </div>
                </Td>
              </Tr>
            ))}
          </tbody>
        </Table>
      )}

      <Modal
        open={createOpen}
        onClose={() => setCreateOpen(false)}
        title="Tenant baru"
        description="Tenant baru dibuat dalam status Trial."
        size="sm"
        footer={
          <>
            <Button variant="ghost" onClick={() => setCreateOpen(false)} className="flex-1">
              Batal
            </Button>
            <Button
              variant="dark"
              className="flex-1"
              onClick={() => createMutation.mutate()}
              disabled={createMutation.isPending || !createForm.name || !createForm.planId}
            >
              Buat tenant
            </Button>
          </>
        }
      >
        <div className="space-y-2">
          <Field label="Nama tenant">
            <Input
              value={createForm.name}
              onChange={(event) => {
                const name = event.target.value;
                setCreateForm((current) => ({
                  ...current,
                  name,
                  ...(slugTouched ? {} : { slug: slugFromName(name) }),
                }));
              }}
            />
          </Field>
          <Field label="Slug subdomain">
            <Input
              value={createForm.slug}
              onChange={(event) => {
                setSlugTouched(true);
                setCreateForm((current) => ({ ...current, slug: event.target.value }));
              }}
              placeholder="kopi-senja"
            />
          </Field>
          <Field label="Nama pemilik">
            <Input
              value={createForm.ownerName}
              onChange={(event) =>
                setCreateForm((current) => ({
                  ...current,
                  ownerName: event.target.value,
                }))
              }
            />
          </Field>
          <Field
            label="Email pemilik (opsional)"
            hint="Untuk login email; pemilik mengatur password lewat kode di halaman Lupa password."
          >
            <Input
              type="email"
              name="ownerEmail"
              value={createForm.ownerEmail}
              onChange={(event) =>
                setCreateForm((current) => ({ ...current, ownerEmail: event.target.value }))
              }
            />
          </Field>
          <Field label="Paket">
            <Select
              value={createForm.planId}
              onChange={(event) =>
                setCreateForm((current) => ({
                  ...current,
                  planId: event.target.value,
                }))
              }
            >
              {plans.map((plan) => (
                <option key={plan.id} value={plan.id}>
                  {plan.name}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="Masa trial (hari)">
            <Input
              type="number"
              min={1}
              max={90}
              value={createForm.trialDays}
              onChange={(event) =>
                setCreateForm((current) => ({
                  ...current,
                  trialDays: event.target.value,
                }))
              }
            />
          </Field>
        </div>
      </Modal>

      <Modal
        open={Boolean(detailId)}
        onClose={() => setDetailId(null)}
        title={detailTenant ? detailTenant.name : 'Detail tenant'}
        description={
          detailTenant
            ? `${detailTenant.slug} · ${detailTenant.ownerName || 'Tanpa pemilik'}`
            : undefined
        }
        size="lg"
        footer={
          <Button variant="ghost" onClick={() => setDetailId(null)} className="flex-1">
            Tutup
          </Button>
        }
      >
        {detailQuery.isLoading && <LoadingState label="Memuat tenant..." />}
        {detailQuery.isError && (
          <ErrorState description={getAdminErrorMessage(detailQuery.error)} />
        )}

        {detailTenant && entitlements && (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center gap-2">
              <Badge tone={tenantStatusTone(detailTenant.status)}>
                {TENANT_STATUS_LABELS[detailTenant.status]}
              </Badge>
              <Badge tone="muted">{detailTenant.plan.name}</Badge>
              <span className="text-[10px] text-muted">
                Berakhir {formatDate(detailTenant.subscriptionEndsAt)}
              </span>
              <a href={detailTenant.subdomainUrl} className="text-[10px] font-semibold underline">
                {detailTenant.subdomainUrl}
              </a>
              <Badge tone={detailTenant.ownerSetupPending ? 'low' : 'ok'}>
                {detailTenant.ownerSetupPending ? 'OWNER belum setup PIN' : 'OWNER aktif'}
              </Badge>
              <Button
                size="sm"
                variant="soft"
                onClick={() => setupLinkMutation.mutate()}
                disabled={setupLinkMutation.isPending}
              >
                Tautan setup OWNER
              </Button>
            </div>

            <div className="grid gap-2 sm:grid-cols-3">
              {(
                [
                  ['outlets', 'Outlet'],
                  ['staff', 'Staf'],
                  ['products', 'Produk'],
                ] as const
              ).map(([resource, label]) => {
                const usage = detailTenant.usage[resource];
                const limit = entitlements.limits[resource];
                return (
                  <div key={resource} className="rounded-lg border border-line p-3">
                    <span className="text-[10px] text-muted">{label}</span>
                    <b className="mt-1 block text-[16px]">
                      {usage}
                      <span className="text-[11px] font-normal text-muted"> / {limit ?? '∞'}</span>
                    </b>
                  </div>
                );
              })}
            </div>

            <div>
              <h3 className="mb-1 text-[11px] font-bold">Fitur aktif</h3>
              <div className="flex flex-wrap gap-1.5">
                {(Object.keys(FEATURE_LABELS) as FeatureCode[]).map((code) => (
                  <Badge key={code} tone={entitlements.features[code] ? 'ok' : 'muted'}>
                    {FEATURE_LABELS[code]}
                  </Badge>
                ))}
              </div>
              {(() => {
                const inPlan = entitlements.plan.features.includes('qr');
                return (
                  <div className="mt-2 flex items-center justify-between gap-3 rounded-lg border border-line p-3">
                    <div>
                      <b className="block text-[11px]">Meja &amp; QR</b>
                      <span className="text-[10px] text-muted">
                        {inPlan
                          ? 'Sudah termasuk paket ini.'
                          : 'Add-on untuk tenant ini: kelola meja, Dine-in di kasir, dan pesan lewat QR meja.'}
                      </span>
                    </div>
                    <Switch
                      label="Aktifkan Meja & QR"
                      checked={inPlan || Boolean(detail?.addons.qr)}
                      disabled={inPlan || qrAddonMutation.isPending}
                      onChange={(event) => qrAddonMutation.mutate(event.target.checked)}
                    />
                  </div>
                );
              })()}
            </div>

            <div className="grid gap-2 sm:grid-cols-2">
              <Field label="Paket">
                <Select
                  value={selectedPlanId}
                  onChange={(event) => setSelectedPlanId(event.target.value)}
                >
                  {plans.map((plan) => (
                    <option key={plan.id} value={plan.id}>
                      {plan.name} · {formatIDR(plan.price)}
                    </option>
                  ))}
                </Select>
              </Field>
              <div className="flex items-end">
                <Button
                  variant="dark"
                  className="w-full"
                  onClick={() => planMutation.mutate()}
                  disabled={
                    planMutation.isPending ||
                    !selectedPlanId ||
                    selectedPlanId === detailTenant.plan.id
                  }
                >
                  Simpan paket
                </Button>
              </div>
            </div>

            {ownerSetupLink && (
              <div className="rounded-lg border border-[#bfe0cf] bg-[#f4fbf6] p-3 text-[10px]">
                Tautan setup PIN OWNER:{' '}
                <a href={ownerSetupLink} className="font-semibold text-ink underline">
                  {ownerSetupLink}
                </a>
              </div>
            )}

            {detailError && (
              <div className="rounded-lg border border-[#f0d6d6] bg-[#fbf3f3] p-3 text-[10px] text-out">
                {detailError}
              </div>
            )}

            <div className="flex flex-wrap gap-2 border-t border-line pt-3">
              <Input
                type="number"
                min={1}
                max={365}
                aria-label="Jumlah hari"
                value={extendDays}
                onChange={(event) => setExtendDays(event.target.value)}
                className="w-20"
              />
              <Button
                size="sm"
                onClick={() => extendMutation.mutate()}
                disabled={extendMutation.isPending || !daysValid}
              >
                Perpanjang {daysValid ? `${days} hari` : ''}
              </Button>
              {detailTenant.status === 'SUSPENDED' ? (
                <Button
                  size="sm"
                  variant="dark"
                  onClick={() => statusMutation.mutate('ACTIVE')}
                  disabled={statusMutation.isPending}
                >
                  Aktifkan kembali
                </Button>
              ) : detailTenant.status !== 'TERMINATED' ? (
                <Button
                  size="sm"
                  variant="danger"
                  onClick={() => statusMutation.mutate('SUSPENDED')}
                  disabled={statusMutation.isPending}
                >
                  Tangguhkan
                </Button>
              ) : (
                <span className="text-[10px] text-muted">
                  Tenant berhenti; data menunggu retensi.
                </span>
              )}
            </div>

            {detailTenant.notes && (
              <p className="rounded-lg border border-line bg-soft p-3 text-[10px] text-muted">
                Catatan internal: {detailTenant.notes}
              </p>
            )}
          </div>
        )}
      </Modal>
      <Modal
        open={Boolean(infoId)}
        onClose={() => setInfoId(null)}
        title="Info tenant"
        footer={
          <Button variant="ghost" onClick={() => setInfoId(null)} className="flex-1">
            Tutup
          </Button>
        }
      >
        {infoQuery.isLoading && <LoadingState label="Memuat info..." />}
        {infoQuery.isError && <ErrorState description={getAdminErrorMessage(infoQuery.error)} />}
        {infoQuery.data && (
          <dl className="space-y-3 text-[13px]">
            {(
              [
                ['Nama', infoQuery.data.tenant.name],
                ['Email', infoQuery.data.contact.email],
                ['Alamat', infoQuery.data.contact.address],
              ] as const
            ).map(([label, value]) => (
              <div key={label}>
                <dt className="text-[11px] text-muted">{label}</dt>
                <dd className="break-words font-semibold text-ink">{value || '-'}</dd>
              </div>
            ))}
          </dl>
        )}
      </Modal>

      <Modal
        open={Boolean(deleteTarget)}
        onClose={() => setDeleteTarget(null)}
        title={deleteTarget ? `Hapus ${deleteTarget.name}?` : 'Hapus tenant'}
        description="Semua data tenant (outlet, staf, produk, pesanan, keuangan, langganan) dihapus permanen dan tidak bisa dikembalikan."
        footer={
          <>
            <Button variant="ghost" onClick={() => setDeleteTarget(null)} className="flex-1">
              Batal
            </Button>
            <Button
              variant="danger"
              className="flex-1"
              disabled={
                !deleteTarget ||
                confirmSlug.trim() !== deleteTarget.slug ||
                deleteMutation.isPending
              }
              onClick={() => deleteTarget && deleteMutation.mutate(deleteTarget)}
            >
              {deleteMutation.isPending ? 'Menghapus...' : 'Hapus permanen'}
            </Button>
          </>
        }
      >
        {deleteTarget && (
          <Field label={`Ketik slug "${deleteTarget.slug}" untuk konfirmasi`}>
            <Input
              value={confirmSlug}
              onChange={(event) => setConfirmSlug(event.target.value)}
              autoComplete="off"
              placeholder={deleteTarget.slug}
            />
          </Field>
        )}
      </Modal>
    </div>
  );
}
