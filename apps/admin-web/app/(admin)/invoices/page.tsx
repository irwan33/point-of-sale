'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  INVOICE_STATUSES,
  INVOICE_STATUS_LABELS,
  formatIDR,
  type InvoiceStatus,
  type PlanSummary,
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
  Table,
  Td,
  Th,
  Tr,
  useToast,
} from '@pos/ui';
import { useState } from 'react';

import { useAdminAuth } from '@/components/admin/admin-auth-provider';
import { adminDownload, adminFetch, getAdminErrorMessage } from '@/lib/api';
import { useDebouncedValue } from '@/lib/use-debounced-value';
import { formatDate, formatDateTime, invoiceStatusTone } from '@/lib/format';
import type { AdminInvoiceDetail, AdminInvoiceListItem } from '@/lib/types';

interface CreateForm {
  tenantId: string;
  dueDate: string;
  baseAmount: string;
}

const emptyCreate: CreateForm = { tenantId: '', dueDate: '', baseAmount: '' };

export default function AdminInvoicesPage() {
  const queryClient = useQueryClient();
  const { toast } = useToast();
  const { admin } = useAdminAuth();
  const [q, setQ] = useState('');
  const debouncedQ = useDebouncedValue(q);
  const [status, setStatus] = useState<'' | InvoiceStatus>('');
  const [detailId, setDetailId] = useState<string | null>(null);
  const [createOpen, setCreateOpen] = useState(false);
  const [createForm, setCreateForm] = useState<CreateForm>(emptyCreate);
  const [rejectReason, setRejectReason] = useState('');
  const [rejectOpen, setRejectOpen] = useState(false);

  const canVerify = admin?.role === 'ADMIN' || admin?.role === 'FINANCE';
  const canCancel = admin?.role === 'ADMIN';

  const invoicesQuery = useQuery({
    queryKey: ['admin', 'invoices', debouncedQ, status],
    queryFn: () => {
      const params = new URLSearchParams({ limit: '100' });
      if (debouncedQ) params.set('q', debouncedQ);
      if (status) params.set('status', status);
      return adminFetch<AdminInvoiceListItem[]>(`/admin/invoices?${params.toString()}`);
    },
  });

  const detailQuery = useQuery({
    queryKey: ['admin', 'invoice', detailId],
    queryFn: () => adminFetch<AdminInvoiceDetail>(`/admin/invoices/${detailId}`),
    enabled: Boolean(detailId),
  });

  const tenantsQuery = useQuery({
    queryKey: ['admin', 'tenants', 'options'],
    queryFn: () => adminFetch<TenantSummary[]>('/admin/tenants?limit=100'),
    enabled: createOpen,
  });

  const plansQuery = useQuery({
    queryKey: ['admin', 'plans'],
    queryFn: () => adminFetch<PlanSummary[]>('/admin/plans'),
    enabled: createOpen,
  });

  const invoices = invoicesQuery.data ?? [];
  const detail = detailQuery.data;

  function invalidate() {
    void queryClient.invalidateQueries({ queryKey: ['admin', 'invoices'] });
    void queryClient.invalidateQueries({ queryKey: ['admin', 'dashboard'] });
    if (detailId) {
      void queryClient.invalidateQueries({ queryKey: ['admin', 'invoice', detailId] });
    }
  }

  const createMutation = useMutation({
    mutationFn: () =>
      adminFetch<AdminInvoiceDetail>('/admin/invoices', {
        method: 'POST',
        body: {
          tenantId: createForm.tenantId,
          ...(createForm.dueDate ? { dueDate: createForm.dueDate } : {}),
          ...(createForm.baseAmount ? { baseAmount: Number(createForm.baseAmount) } : {}),
        },
      }),
    onSuccess: (invoice) => {
      toast(`Tagihan ${invoice.invoiceNo} dibuat.`, 'success');
      setCreateOpen(false);
      setCreateForm(emptyCreate);
      invalidate();
      setDetailId(invoice.id);
    },
    onError: (error) => toast(getAdminErrorMessage(error), 'error'),
  });

  const verifyMutation = useMutation({
    mutationFn: () => {
      if (!detailId) {
        throw new Error('Tagihan tidak ditemukan.');
      }
      return adminFetch<AdminInvoiceDetail>(`/admin/invoices/${detailId}/verify`, {
        method: 'POST',
        body: {},
      });
    },
    onSuccess: () => {
      toast('Pembayaran diverifikasi dan langganan diperpanjang.', 'success');
      invalidate();
    },
    onError: (error) => toast(getAdminErrorMessage(error), 'error'),
  });

  const rejectMutation = useMutation({
    mutationFn: () => {
      if (!detailId) {
        throw new Error('Tagihan tidak ditemukan.');
      }
      return adminFetch<AdminInvoiceDetail>(`/admin/invoices/${detailId}/reject`, {
        method: 'POST',
        body: { reason: rejectReason },
      });
    },
    onSuccess: () => {
      toast('Bukti pembayaran ditolak.', 'success');
      setRejectOpen(false);
      setRejectReason('');
      invalidate();
    },
    onError: (error) => toast(getAdminErrorMessage(error), 'error'),
  });

  const cancelMutation = useMutation({
    mutationFn: () => {
      if (!detailId) {
        throw new Error('Tagihan tidak ditemukan.');
      }
      return adminFetch<AdminInvoiceDetail>(`/admin/invoices/${detailId}/cancel`, {
        method: 'POST',
        body: {},
      });
    },
    onSuccess: () => {
      toast('Tagihan dibatalkan.', 'success');
      invalidate();
    },
    onError: (error) => toast(getAdminErrorMessage(error), 'error'),
  });

  async function downloadProof(proofId: string, fileName: string) {
    if (!detailId) {
      return;
    }

    try {
      const blob = await adminDownload(`/admin/invoices/${detailId}/proofs/${proofId}`);
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = fileName;
      link.click();
      URL.revokeObjectURL(url);
    } catch (error) {
      toast(getAdminErrorMessage(error), 'error');
    }
  }

  const canActOnInvoice =
    detail && detail.status !== 'PAID' && detail.status !== 'CANCELLED' && canVerify;
  const canVerifyNow = Boolean(canActOnInvoice && detail?.status === 'PENDING_VERIFICATION');

  return (
    <div>
      <PageHeader
        title="Tagihan"
        description="Verifikasi transfer manual dan pantau tagihan semua tenant."
        actions={
          <>
            <Button size="sm" onClick={() => void invoicesQuery.refetch()}>
              Muat ulang
            </Button>
            <Button
              size="sm"
              variant="dark"
              onClick={() => setCreateOpen(true)}
              disabled={!canVerify}
            >
              + Tagihan manual
            </Button>
          </>
        }
      />

      <div className="mb-3 flex flex-wrap items-center gap-2">
        <Input
          value={q}
          onChange={(event) => setQ(event.target.value)}
          placeholder="Cari nomor tagihan atau tenant"
          className="max-w-xs"
        />
        <Select
          value={status}
          onChange={(event) => setStatus(event.target.value as '' | InvoiceStatus)}
          className="max-w-[180px]"
        >
          <option value="">Semua status</option>
          {INVOICE_STATUSES.map((item) => (
            <option key={item} value={item}>
              {INVOICE_STATUS_LABELS[item]}
            </option>
          ))}
        </Select>
      </div>

      {invoicesQuery.isLoading ? (
        <LoadingState />
      ) : invoicesQuery.isError ? (
        <ErrorState
          title="Gagal memuat tagihan"
          action={<Button size="sm" onClick={() => invoicesQuery.refetch()}>Coba lagi</Button>}
        />
      ) : invoices.length === 0 ? (
        <EmptyState title="Belum ada tagihan" description="Buat tagihan manual untuk memulai." />
      ) : (
        <Table>
          <thead>
            <tr>
              <Th>Tagihan</Th>
              <Th>Tenant</Th>
              <Th>Status</Th>
              <Th>Jatuh tempo</Th>
              <Th align="right">Total</Th>
              <Th />
            </tr>
          </thead>
          <tbody>
            {invoices.map((invoice) => (
              <Tr key={invoice.id}>
                <Td>
                  <b className="text-[11px]">{invoice.invoiceNo}</b>
                  <span className="block text-[9px] text-muted">
                    {invoice.planName} · {invoice.proofCount} bukti
                  </span>
                </Td>
                <Td>
                  <b className="text-[11px]">{invoice.tenantName}</b>
                  <span className="block text-[9px] text-muted">{invoice.tenantSlug}</span>
                </Td>
                <Td>
                  <Badge tone={invoiceStatusTone(invoice.status)}>
                    {INVOICE_STATUS_LABELS[invoice.status]}
                  </Badge>
                </Td>
                <Td>{formatDate(invoice.dueAt)}</Td>
                <Td align="right">{formatIDR(invoice.totalAmount)}</Td>
                <Td align="right">
                  <Button size="sm" variant="ghost" onClick={() => setDetailId(invoice.id)}>
                    Lihat
                  </Button>
                </Td>
              </Tr>
            ))}
          </tbody>
        </Table>
      )}

      <Modal
        open={createOpen}
        onClose={() => setCreateOpen(false)}
        title="Tagihan manual"
        description="Tagihan dibuat untuk periode berikutnya sesuai paket tenant."
        size="sm"
        footer={
          <>
            <Button variant="ghost" onClick={() => setCreateOpen(false)} className="flex-1">
              Batal
            </Button>
            <Button
              variant="dark"
              onClick={() => createMutation.mutate()}
              disabled={!createForm.tenantId || createMutation.isPending}
              className="flex-1"
            >
              {createMutation.isPending ? 'Menyimpan...' : 'Buat tagihan'}
            </Button>
          </>
        }
      >
        <div className="space-y-2">
          <Field label="Tenant">
            <Select
              value={createForm.tenantId}
              onChange={(event) =>
                setCreateForm((current) => ({ ...current, tenantId: event.target.value }))
              }
            >
              <option value="">Pilih tenant</option>
              {(tenantsQuery.data ?? []).map((tenant) => (
                <option key={tenant.id} value={tenant.id}>
                  {tenant.name} · {tenant.plan.name}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="Jatuh tempo (opsional)">
            <Input
              type="date"
              value={createForm.dueDate}
              onChange={(event) =>
                setCreateForm((current) => ({ ...current, dueDate: event.target.value }))
              }
            />
          </Field>
          <Field label="Nominal dasar (opsional)">
            <Input
              type="number"
              min={0}
              value={createForm.baseAmount}
              onChange={(event) =>
                setCreateForm((current) => ({ ...current, baseAmount: event.target.value }))
              }
              placeholder={
                createForm.tenantId
                  ? String(
                      plansQuery.data?.find(
                        (plan) =>
                          plan.code ===
                          tenantsQuery.data?.find(
                            (tenant) => tenant.id === createForm.tenantId,
                          )?.plan.code,
                      )?.price ?? '',
                    )
                  : ''
              }
            />
          </Field>
        </div>
      </Modal>

      <Modal
        open={Boolean(detailId)}
        onClose={() => setDetailId(null)}
        title={detail ? `Tagihan ${detail.invoiceNo}` : 'Detail tagihan'}
        description={detail ? `${detail.tenantName} · ${detail.planName}` : undefined}
        size="lg"
        footer={
          <>
            <Button variant="ghost" onClick={() => setDetailId(null)} className="flex-1">
              Tutup
            </Button>
            {canActOnInvoice && (
              <>
                {canVerifyNow && (
                  <Button
                    variant="ghost"
                    onClick={() => setRejectOpen(true)}
                    disabled={rejectMutation.isPending}
                  >
                    Tolak bukti
                  </Button>
                )}
                {canCancel && (
                  <Button
                    variant="ghost"
                    onClick={() => cancelMutation.mutate()}
                    disabled={cancelMutation.isPending}
                  >
                    Batalkan
                  </Button>
                )}
                {canVerifyNow && (
                  <Button
                    variant="dark"
                    onClick={() => verifyMutation.mutate()}
                    disabled={verifyMutation.isPending}
                  >
                    {verifyMutation.isPending ? 'Memverifikasi...' : 'Verifikasi lunas'}
                  </Button>
                )}
              </>
            )}
          </>
        }
      >
        {detailQuery.isLoading ? (
          <LoadingState />
        ) : detailQuery.isError ? (
          <ErrorState
            title="Gagal memuat tagihan"
            action={<Button size="sm" onClick={() => detailQuery.refetch()}>Coba lagi</Button>}
          />
        ) : detail ? (
          <div className="space-y-3 text-[11px]">
            <div className="grid grid-cols-2 gap-2">
              <Info label="Status" value={INVOICE_STATUS_LABELS[detail.status]} />
              <Info label="Tenant" value={`${detail.tenantName} (${detail.tenantSlug})`} />
              <Info label="Periode" value={`${formatDate(detail.periodStart)} – ${formatDate(detail.periodEnd)}`} />
              <Info label="Jatuh tempo" value={formatDate(detail.dueAt)} />
              <Info label="Kode unik" value={String(detail.uniqueCode)} />
              <Info
                label="Diverifikasi"
                value={detail.verifiedAt ? formatDateTime(detail.verifiedAt) : '-'}
              />
            </div>

            <div className="rounded-lg bg-soft p-3">
              <div className="flex justify-between">
                <span className="text-muted">Harga paket</span>
                <span>{formatIDR(detail.baseAmount)}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-muted">Kode unik</span>
                <span>{formatIDR(detail.uniqueCode)}</span>
              </div>
              <div className="mt-1 flex justify-between border-t border-line pt-1">
                <b>Total</b>
                <b className="text-[14px]">{formatIDR(detail.totalAmount)}</b>
              </div>
            </div>

            {detail.rejectionReason && (
              <div className="rounded-lg border border-[#f0d6d6] bg-[#fbf3f3] p-2.5 text-out">
                Alasan penolakan: {detail.rejectionReason}
              </div>
            )}

            <div>
              <b>Bukti pembayaran</b>
              {detail.proofs.length === 0 ? (
                <p className="mt-1 text-muted">Belum ada bukti diunggah.</p>
              ) : (
                <div className="mt-1 space-y-1">
                  {detail.proofs.map((proof) => (
                    <div
                      key={proof.id}
                      className="flex items-center justify-between rounded-lg border border-line px-2.5 py-1.5"
                    >
                      <div>
                        <b className="block">{proof.originalName}</b>
                        <span className="text-[9px] text-muted">
                          {formatDateTime(proof.createdAt)} · {(proof.sizeBytes / 1024).toFixed(0)} KB
                        </span>
                      </div>
                      <Button
                        size="sm"
                        variant="ghost"
                        onClick={() => void downloadProof(proof.id, proof.originalName)}
                      >
                        Unduh
                      </Button>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {detail.payments.length > 0 && (
              <div>
                <b>Pembayaran</b>
                <div className="mt-1 space-y-1">
                  {detail.payments.map((payment) => (
                    <div
                      key={payment.id}
                      className="flex items-center justify-between rounded-lg border border-line px-2.5 py-1.5"
                    >
                      <span>
                        {formatDateTime(payment.paidAt)}
                        {payment.verifiedByName ? ` · ${payment.verifiedByName}` : ''}
                      </span>
                      <b>{formatIDR(payment.amount)}</b>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        ) : null}
      </Modal>

      <Modal
        open={rejectOpen}
        onClose={() => setRejectOpen(false)}
        title="Tolak bukti pembayaran"
        size="sm"
        footer={
          <>
            <Button variant="ghost" onClick={() => setRejectOpen(false)} className="flex-1">
              Batal
            </Button>
            <Button
              variant="dark"
              onClick={() => rejectMutation.mutate()}
              disabled={rejectReason.trim().length < 3 || rejectMutation.isPending}
              className="flex-1"
            >
              Tolak
            </Button>
          </>
        }
      >
        <Field label="Alasan penolakan">
          <Input
            value={rejectReason}
            onChange={(event) => setRejectReason(event.target.value)}
            placeholder="Contoh: nominal tidak sesuai"
          />
        </Field>
      </Modal>
    </div>
  );
}

function Info({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-lg border border-line px-2.5 py-1.5">
      <span className="block text-[9px] text-muted">{label}</span>
      <b className="text-[11px]">{value}</b>
    </div>
  );
}
