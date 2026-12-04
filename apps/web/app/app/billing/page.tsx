'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  INVOICE_STATUS_LABELS,
  NOTIFICATION_TYPE_LABELS,
  formatIDR,
  type BillingOverview,
  type InvoiceDetail,
  type InvoiceStatus,
  type InvoiceSummary,
  type TenantNotificationDto,
} from '@pos/shared';
import {
  Badge,
  Button,
  Card,
  EmptyState,
  ErrorState,
  LoadingState,
  Modal,
  PageHeader,
  useToast,
} from '@pos/ui';
import { useRef, useState } from 'react';

import { apiDownloadFile, apiFetch, apiUploadFile, getApiErrorMessage } from '@/lib/api';
import { formatDateTime } from '@/lib/format';
import { PlanSwitch } from '@/components/staff/plan-switch';
import { useAuth } from '@/components/providers/auth-provider';

interface NotificationResponse {
  items: TenantNotificationDto[];
  unreadCount: number;
}

function invoiceTone(status: InvoiceStatus) {
  if (status === 'PAID') {
    return 'ok' as const;
  }
  if (status === 'CANCELLED') {
    return 'muted' as const;
  }
  if (status === 'OVERDUE') {
    return 'out' as const;
  }
  return 'low' as const;
}

function statusLabel(status: InvoiceStatus): string {
  return INVOICE_STATUS_LABELS[status];
}

export default function BillingPage() {
  const queryClient = useQueryClient();
  const staffIsOwner = useAuth().staff?.role === 'OWNER';
  const { toast } = useToast();
  const fileInputRef = useRef<HTMLInputElement>(null);

  const overviewQuery = useQuery({
    queryKey: ['billing', 'overview'],
    queryFn: () => apiFetch<BillingOverview>('/billing/overview'),
  });

  const invoicesQuery = useQuery({
    queryKey: ['billing', 'invoices'],
    queryFn: () => apiFetch<InvoiceSummary[]>('/billing/invoices?limit=30'),
  });

  const notificationsQuery = useQuery({
    queryKey: ['billing', 'notifications'],
    queryFn: () => apiFetch<NotificationResponse>('/billing/notifications'),
  });

  const [selectedInvoiceId, setSelectedInvoiceId] = useState<string | null>(null);
  const selectedQuery = useQuery({
    queryKey: ['billing', 'invoice', selectedInvoiceId],
    queryFn: () => apiFetch<InvoiceDetail>(`/billing/invoices/${selectedInvoiceId}`),
    enabled: Boolean(selectedInvoiceId),
  });

  const overview = overviewQuery.data;
  const invoices = invoicesQuery.data ?? [];
  const notifications = notificationsQuery.data?.items ?? [];
  const unreadCount = notificationsQuery.data?.unreadCount ?? 0;

  const uploadMutation = useMutation({
    mutationFn: async (input: { invoiceId: string; file: File }) =>
      apiUploadFile<InvoiceDetail>(`/billing/invoices/${input.invoiceId}/proof`, input.file),
    onSuccess: async () => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['billing'] }),
        queryClient.invalidateQueries({ queryKey: ['entitlements'] }),
      ]);
      toast('Bukti terkirim. Menunggu verifikasi admin.', 'success');
    },
    onError: (error) => {
      toast(getApiErrorMessage(error), 'error');
    },
  });

  const readMutation = useMutation({
    mutationFn: () =>
      apiFetch('/billing/notifications/read', {
        method: 'POST',
        body: {},
      }),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ['billing', 'notifications'] });
    },
  });

  function openInvoice(invoiceId: string) {
    setSelectedInvoiceId(invoiceId);
  }

  async function downloadProof(invoiceId: string, proofId: string, fileName: string) {
    try {
      const blob = await apiDownloadFile(`/billing/invoices/${invoiceId}/proofs/${proofId}`);
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = fileName;
      link.click();
      URL.revokeObjectURL(url);
    } catch (error) {
      toast(getApiErrorMessage(error), 'error');
    }
  }

  function handleUpload(invoiceId: string) {
    const file = fileInputRef.current?.files?.[0];
    if (!file) {
      return;
    }

    if (!['image/jpeg', 'image/png', 'application/pdf'].includes(file.type)) {
      toast('Format tidak didukung. Gunakan JPG, PNG, atau PDF.', 'error');
      return;
    }

    if (file.size > 5 * 1024 * 1024) {
      toast('Berkas terlalu besar. Maksimal 5 MB.', 'error');
      return;
    }

    uploadMutation.mutate({ invoiceId, file });
    if (fileInputRef.current) {
      fileInputRef.current.value = '';
    }
  }

  const detail = selectedQuery.data;

  return (
    <div className="mx-auto w-full max-w-4xl">
      <PageHeader
        title="Tagihan & Langganan"
        description="Kelola pembayaran transfer dan pantau status langganan."
        actions={
          unreadCount > 0 ? (
            <Button
              size="sm"
              variant="ghost"
              onClick={() => readMutation.mutate()}
              disabled={readMutation.isPending}
            >
              Tandai {unreadCount} notifikasi dibaca
            </Button>
          ) : undefined
        }
      />

      {overviewQuery.isLoading ? (
        <LoadingState />
      ) : overviewQuery.isError ? (
        <ErrorState
          title="Gagal memuat tagihan"
          action={<Button size="sm" onClick={() => overviewQuery.refetch()}>Coba lagi</Button>}
        />
      ) : overview ? (
        <div className="grid gap-3 sm:grid-cols-[1fr_1.2fr]">
          <Card className="p-4">
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-bold text-muted">Langganan</span>
              <Badge tone={overview.status === 'ACTIVE' ? 'ok' : overview.status === 'TRIAL' ? 'low' : 'out'}>
                {overview.status}
              </Badge>
            </div>
            <p className="mt-2 text-[20px] font-bold">{overview.planName}</p>
            {staffIsOwner && <PlanSwitch />}
            <p className="mt-1 text-[11px] text-muted">
              {overview.subscriptionEndsAt
                ? `Aktif hingga ${formatDateTime(overview.subscriptionEndsAt)}`
                : 'Belum ada tanggal aktif'}
            </p>
            {overview.graceEndsAt && (
              <p className="mt-1 text-[10px] text-low">
                Masa tenggang hingga {formatDateTime(overview.graceEndsAt)}
              </p>
            )}
            <div className="mt-3 rounded-lg bg-soft p-2.5">
              <span className="text-[10px] text-muted">Total tagihan terbuka</span>
              <p className="text-[16px] font-bold">{formatIDR(overview.openInvoiceTotal)}</p>
              <p className="text-[10px] text-muted">{overview.openInvoiceCount} tagihan</p>
            </div>
          </Card>

          <Card className="p-4">
            <span className="text-[11px] font-bold text-muted">Rekening tujuan transfer</span>
            {overview.bankAccounts.length === 0 ? (
              <p className="mt-2 text-[11px] text-muted">
                Admin belum menambahkan rekening penerima.
              </p>
            ) : (
              <div className="mt-2 space-y-2">
                {overview.bankAccounts.map((account) => (
                  <div key={account.id} className="rounded-lg border border-line p-2.5">
                    <div className="flex items-center justify-between">
                      <b className="text-[12px]">{account.bankName}</b>
                      <span className="font-mono text-[12px]">{account.accountNumber}</span>
                    </div>
                    <span className="text-[10px] text-muted">a.n. {account.accountHolderName}</span>
                  </div>
                ))}
              </div>
            )}
            <p className="mt-2 text-[10px] leading-relaxed text-muted">
              Transfer sesuai total tagihan (termasuk kode unik) lalu unggah bukti pada tagihan terkait.
            </p>
          </Card>
        </div>
      ) : null}

      {overview && (
        <Card className="mt-3 p-4" data-testid="subscription-bill">
          <div className="flex items-start justify-between gap-3">
            <div>
              <span className="text-[11px] font-bold text-muted">Tagihan langganan per bulan</span>
              <p className="mt-0.5 text-[10px] text-muted">Per usaha sesuai paket; selama masa trial Rp0.</p>
            </div>
            <div className="text-right">
              <span className="block text-[10px] text-muted">Total tagihan</span>
              <b className="text-[16px]" data-testid="subscription-bill-total">{formatIDR(overview.subscriptionBill.total)}</b>
            </div>
          </div>
          <ul className="mt-3 divide-y divide-line">
            {overview.subscriptionBill.businesses.map((business) => (
              <li key={business.slug} className="flex items-center justify-between gap-3 py-2" data-testid={`bill-${business.slug}`}>
                <span className="min-w-0">
                  <b className="text-[12px]">{business.name}</b>{' '}
                  {business.current && <Badge tone="muted">Saat ini</Badge>}
                  <span className="block text-[10px] text-muted">
                    {business.planName}
                    {business.trialEndsAt ? ` · Trial hingga ${formatDateTime(business.trialEndsAt)}` : ''}
                  </span>
                </span>
                <b className="shrink-0 text-[12px]">{formatIDR(business.amount)}</b>
              </li>
            ))}
          </ul>
        </Card>
      )}

      {notifications.length > 0 && (
        <Card className="mt-3 p-3">
          <b className="text-[11px]">Notifikasi</b>
          <div className="mt-2 space-y-1.5">
            {notifications.slice(0, 5).map((notification) => (
              <div
                key={notification.id}
                className={
                  notification.readAt
                    ? 'rounded-lg border border-line px-2.5 py-2'
                    : 'rounded-lg border border-[#d8e4f0] bg-[#f4f8fc] px-2.5 py-2'
                }
              >
                <div className="flex items-center justify-between gap-2">
                  <b className="text-[11px]">{notification.title}</b>
                  <span className="text-[9px] text-muted">
                    {NOTIFICATION_TYPE_LABELS[notification.type]}
                  </span>
                </div>
                <p className="text-[10px] text-muted">{notification.message}</p>
                <span className="text-[9px] text-faint">{formatDateTime(notification.createdAt)}</span>
              </div>
            ))}
          </div>
        </Card>
      )}

      <Card className="mt-3 overflow-hidden">
        <div className="border-b border-line px-3 py-2.5">
          <b className="text-[12px]">Riwayat tagihan</b>
        </div>
        {invoicesQuery.isLoading ? (
          <div className="p-4">
            <LoadingState />
          </div>
        ) : invoices.length === 0 ? (
          <div className="p-4">
            <EmptyState title="Belum ada tagihan" description="Tagihan akan muncul di sini." />
          </div>
        ) : (
          <div className="divide-y divide-line">
            {invoices.map((invoice) => (
              <div key={invoice.id} className="flex flex-wrap items-center gap-2 px-3 py-2.5">
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2">
                    <b className="text-[11px]">{invoice.invoiceNo}</b>
                    <Badge tone={invoiceTone(invoice.status)}>
                      {statusLabel(invoice.status)}
                    </Badge>
                  </div>
                  <p className="text-[10px] text-muted">
                    {invoice.planName} · jatuh tempo {formatDateTime(invoice.dueAt)}
                  </p>
                </div>
                <div className="text-right">
                  <b className="block text-[12px]">{formatIDR(invoice.totalAmount)}</b>
                  <span className="text-[9px] text-muted">kode unik {invoice.uniqueCode}</span>
                </div>
                <Button size="sm" variant="ghost" onClick={() => openInvoice(invoice.id)}>
                  Lihat
                </Button>
              </div>
            ))}
          </div>
        )}
      </Card>

      <Modal
        open={Boolean(selectedInvoiceId)}
        onClose={() => setSelectedInvoiceId(null)}
        title={detail ? `Tagihan ${detail.invoiceNo}` : 'Detail tagihan'}
        size="lg"
      >
        {selectedQuery.isLoading && !detail ? (
          <LoadingState />
        ) : detail ? (
          <div className="space-y-3 text-[11px]">
            <div className="grid grid-cols-2 gap-2">
              <Info label="Status" value={statusLabel(detail.status)} />
              <Info label="Paket" value={detail.planName} />
              <Info label="Periode mulai" value={formatDateTime(detail.periodStart)} />
              <Info label="Periode berakhir" value={formatDateTime(detail.periodEnd)} />
              <Info label="Jatuh tempo" value={formatDateTime(detail.dueAt)} />
              <Info label="Kode unik" value={String(detail.uniqueCode)} />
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
                <b>Total transfer</b>
                <b className="text-[14px]">{formatIDR(detail.totalAmount)}</b>
              </div>
            </div>

            {detail.rejectionReason && (
              <div className="rounded-lg border border-[#f0d6d6] bg-[#fbf3f3] p-2.5 text-out">
                Bukti ditolak: {detail.rejectionReason}
              </div>
            )}

            <div>
              <b>Bukti pembayaran</b>
              {detail.proofs.length === 0 ? (
                <p className="mt-1 text-muted">Belum ada bukti diunggah.</p>
              ) : (
                <div className="mt-1 space-y-1">
                  {detail.proofs.map((proof) => (
                    <div key={proof.id} className="flex items-center justify-between rounded-lg border border-line px-2.5 py-1.5">
                      <span className="truncate">{proof.originalName}</span>
                      <Button
                        size="sm"
                        variant="ghost"
                        onClick={() => void downloadProof(detail.id, proof.id, proof.originalName)}
                      >
                        Unduh
                      </Button>
                    </div>
                  ))}
                </div>
              )}

              {detail.status !== 'PAID' && detail.status !== 'CANCELLED' && (
                <div className="mt-2 flex items-center gap-2">
                  <input
                    ref={fileInputRef}
                    type="file"
                    accept="image/jpeg,image/png,application/pdf"
                    className="hidden"
                    onChange={() => handleUpload(detail.id)}
                  />
                  <Button
                    size="sm"
                    onClick={() => fileInputRef.current?.click()}
                    disabled={uploadMutation.isPending}
                  >
                    {uploadMutation.isPending ? 'Mengunggah...' : 'Unggah bukti'}
                  </Button>
                  <span className="text-[9px] text-muted">JPG/PNG/PDF, maks. 5 MB</span>
                </div>
              )}
            </div>

            {detail.payments.length > 0 && (
              <div>
                <b>Pembayaran terverifikasi</b>
                <div className="mt-1 space-y-1">
                  {detail.payments.map((payment) => (
                    <div key={payment.id} className="flex justify-between rounded-lg border border-line px-2.5 py-1.5">
                      <span>{formatDateTime(payment.paidAt)}</span>
                      <b>{formatIDR(payment.amount)}</b>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        ) : (
          <ErrorState
            title="Gagal memuat tagihan"
            action={<Button size="sm" onClick={() => selectedQuery.refetch()}>Coba lagi</Button>}
          />
        )}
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
