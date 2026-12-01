'use client';

import { useQuery } from '@tanstack/react-query';
import { formatIDR } from '@pos/shared';
import { Badge, Card } from '@pos/ui';

import { apiFetch } from '@/lib/api';
import type { BusinessesRevenue } from '@/lib/types';

/** Omset semua usaha milik pemilik (akun yang sama); tampil bila pemilik punya lebih dari satu usaha. */
export function BusinessesOverview() {
  const query = useQuery({
    queryKey: ['dashboard', 'businesses'],
    queryFn: () => apiFetch<BusinessesRevenue>('/dashboard/businesses'),
    refetchInterval: 60_000,
  });
  const data = query.data;
  if (!data || data.businesses.length < 2) return null;

  return (
    <Card className="mb-3 min-w-0 overflow-hidden p-4 sm:p-5" data-testid="businesses-overview">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <b className="text-[12px] text-ink">Omset semua usaha</b>
          <p className="mt-0.5 text-[10px] text-muted">{data.businesses.length} usaha · pesanan lunas</p>
        </div>
        <div className="flex gap-5 text-right">
          <div>
            <span className="block text-[9px] text-muted">Hari ini</span>
            <b className="text-[14px] text-ink" data-testid="businesses-total-today">{formatIDR(data.totalToday)}</b>
          </div>
          <div>
            <span className="block text-[9px] text-muted">Bulan ini</span>
            <b className="text-[14px] text-ink" data-testid="businesses-total-month">{formatIDR(data.totalMonth)}</b>
          </div>
        </div>
      </div>
      <table className="mt-3 w-full text-[11px]">
        <thead>
          <tr className="text-left text-[9px] text-muted">
            <th className="py-1 font-semibold">Usaha</th>
            <th className="py-1 text-right font-semibold">Hari ini</th>
            <th className="py-1 text-right font-semibold">Bulan ini</th>
          </tr>
        </thead>
        <tbody>
          {data.businesses.map((business) => (
            <tr key={business.slug} className="border-t border-line" data-testid={`business-${business.slug}`}>
              <td className="py-2">
                <span className="font-semibold text-ink">{business.name}</span>{' '}
                {business.current && <Badge tone="muted">Saat ini</Badge>}
                <span className="block text-[9px] text-muted">
                  {business.outlets} outlet · {business.paidToday} pesanan hari ini
                </span>
              </td>
              <td className="py-2 text-right text-ink">{formatIDR(business.revenueToday)}</td>
              <td className="py-2 text-right text-ink">{formatIDR(business.revenueMonth)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </Card>
  );
}
