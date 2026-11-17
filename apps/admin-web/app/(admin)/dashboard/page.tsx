'use client';

import { useQuery } from '@tanstack/react-query';
import { TENANT_STATUS_LABELS, formatIDR } from '@pos/shared';
import {
  Badge,
  Button,
  EmptyState,
  ErrorState,
  KpiCard,
  LoadingState,
  PageHeader,
  SectionCard,
} from '@pos/ui';
import Link from 'next/link';

import { adminFetch, getAdminErrorMessage } from '@/lib/api';
import { formatDate, formatDateTime, tenantStatusTone } from '@/lib/format';
import type { AdminDashboard } from '@/lib/types';

export default function AdminDashboardPage() {
  const dashboardQuery = useQuery({
    queryKey: ['admin', 'dashboard'],
    queryFn: () => adminFetch<AdminDashboard>('/admin/dashboard'),
    refetchInterval: 30_000,
  });

  if (dashboardQuery.isLoading) {
    return <LoadingState label="Memuat ringkasan..." />;
  }

  if (dashboardQuery.isError) {
    return (
      <ErrorState
        description={getAdminErrorMessage(dashboardQuery.error)}
        action={
          <Button size="sm" onClick={() => void dashboardQuery.refetch()}>
            Coba lagi
          </Button>
        }
      />
    );
  }

  const data = dashboardQuery.data;
  if (!data) {
    return <EmptyState title="Ringkasan tidak tersedia" />;
  }

  const maxPlan = Math.max(1, ...data.planDistribution.map((item) => item.count));

  return (
    <div>
      <PageHeader
        title="Ringkasan"
        description={`Per ${formatDate(data.generatedAt)}`}
        actions={
          <Button size="sm" onClick={() => void dashboardQuery.refetch()}>
            Muat ulang
          </Button>
        }
      />

      <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
        <KpiCard label="MRR" value={formatIDR(data.mrr)} />
        <KpiCard label="Total tenant" value={data.totalTenants} />
        <KpiCard label="Tenant aktif" value={data.byStatus.ACTIVE ?? 0} />
        <KpiCard label="Jatuh tempo" value={data.byStatus.OVERDUE ?? 0} />
        <KpiCard label="Trial" value={data.byStatus.TRIAL ?? 0} />
        <KpiCard label="Ditangguhkan" value={data.byStatus.SUSPENDED ?? 0} />
        <KpiCard label="Berhenti" value={data.byStatus.TERMINATED ?? 0} />
        <KpiCard label="Churn bulan ini" value={data.churnThisMonth} />
      </div>

      <div className="mt-3 grid gap-3 lg:grid-cols-2">
        <SectionCard title="Distribusi paket" description="Tenant aktif dan jatuh tempo">
          {data.planDistribution.length === 0 ? (
            <EmptyState title="Belum ada tenant berbayar" />
          ) : (
            <div className="space-y-3">
              {data.planDistribution.map((item) => (
                <div
                  key={item.name}
                  className="grid grid-cols-[90px_1fr_40px] items-center gap-2 text-[11px]"
                >
                  <span>{item.name}</span>
                  <span className="h-2 overflow-hidden rounded-full border border-line bg-soft">
                    <span
                      className="block h-full bg-action"
                      style={{ width: `${(item.count / maxPlan) * 100}%` }}
                    />
                  </span>
                  <b className="text-right">{item.count}</b>
                </div>
              ))}
            </div>
          )}
        </SectionCard>

        <SectionCard title="Perlu perhatian" description="Overdue atau trial hampir habis">
          {data.attention.length === 0 ? (
            <EmptyState title="Tidak ada tenant yang perlu perhatian" />
          ) : (
            data.attention.map((tenant) => (
              <div
                key={tenant.id}
                className="flex items-center justify-between gap-3 border-b border-[#f0f0ee] py-2.5 last:border-0"
              >
                <div>
                  <b className="text-[11px]">{tenant.name}</b>
                  <p className="text-[10px] text-muted">
                    {tenant.plan ?? '-'} · berakhir {formatDate(tenant.endsAt)}
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  <Badge tone={tenantStatusTone(tenant.status)}>
                    {TENANT_STATUS_LABELS[tenant.status]}
                  </Badge>
                  <Link href="/tenants">
                    <Button size="sm">Buka</Button>
                  </Link>
                </div>
              </div>
            ))
          )}
        </SectionCard>
      </div>

      <SectionCard title="Aktivitas admin terbaru" className="mt-3">
        {data.recentAudit.length === 0 ? (
          <EmptyState title="Belum ada aktivitas" />
        ) : (
          data.recentAudit.map((log) => (
            <div
              key={log.id}
              className="flex items-center justify-between gap-3 border-b border-[#f0f0ee] py-2 last:border-0"
            >
              <div>
                <b className="text-[11px]">{log.actorName}</b>
                <p className="text-[10px] text-muted">{log.action}</p>
              </div>
              <span className="whitespace-nowrap text-[9px] text-faint">
                {formatDateTime(log.createdAt)}
              </span>
            </div>
          ))
        )}
      </SectionCard>
    </div>
  );
}
