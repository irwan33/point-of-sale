'use client';

import { useQuery } from '@tanstack/react-query';
import {
  STAFF_ROLE_LABELS,
  STAFF_ROLE_TABS,
  STAFF_TAB_LABELS,
  STAFF_TABS,
  type FeatureCode,
  type StaffTab,
} from '@pos/shared';
import { Badge, Button, Card, cn } from '@pos/ui';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import type { ReactNode } from 'react';

import { useAuth } from '@/components/providers/auth-provider';
import { SwitchTenantButton } from '@/components/staff/switch-tenant-button';
import { LogoutIcon, TabIcon } from '@/components/staff/tab-icons';
import { apiFetch } from '@/lib/api';
import { useEntitlements } from '@/lib/entitlements';
import { formatDate, initials, trialDaysLeft } from '@/lib/format';
import { useIsPhone } from '@/lib/use-phone';
import type { StoreDto } from '@/lib/types';

const TAB_FEATURES: Partial<Record<StaffTab, FeatureCode>> = {
  kds: 'kds',
  inv: 'inv',
  tables: 'qr',
  web: 'web',
};

// Halaman yang butuh fitur paket; tanpa fitur itu halaman tidak dirender sehingga endpoint-nya tidak dipanggil.
const PATH_FEATURES: Record<string, FeatureCode> = {
  '/app/kds': 'kds',
  '/app/inventory': 'inv',
  '/app/tables': 'qr',
  '/app/website': 'web',
  '/app/finance/audit': 'inv',
  '/app/finance/purchases': 'buy',
  '/app/finance/cash-counts': 'cash',
  '/app/finance/period-close': 'close',
  '/app/finance/assets': 'asset',
  '/app/finance/loans': 'loan',
  '/app/finance/equity': 'equity',
};

const TAB_PATHS: Record<StaffTab, string> = {
  home: '/app/home',
  pos: '/app/pos',
  orders: '/app/orders',
  kds: '/app/kds',
  inv: '/app/inventory',
  prod: '/app/products',
  tables: '/app/tables',
  web: '/app/website',
  rep: '/app/reports',
  bill: '/app/billing',
  fin: '/app/finance',
  set: '/app/settings',
};

export function StaffShell({ children }: { children: ReactNode }) {
  const { staff, logout } = useAuth();
  const pathname = usePathname();
  const router = useRouter();

  const storeQuery = useQuery({
    queryKey: ['store'],
    queryFn: () => apiFetch<StoreDto>('/store'),
    enabled: Boolean(staff),
    staleTime: 30_000,
  });

  const entitlementsQuery = useEntitlements(Boolean(staff));

  const store = storeQuery.data;
  const entitlements = entitlementsQuery.data;
  const brandName = store?.name ?? 'Kopi Sore';
  const allowedTabs = staff ? STAFF_ROLE_TABS[staff.role] : null;
  const visibleTabs = staff
    ? (allowedTabs ?? STAFF_TABS).filter((tab): tab is StaffTab => {
        if (!tab) {
          return false;
        }

        if (tab === 'bill' && staff.role !== 'OWNER') {
          return false;
        }

        if (
          tab === 'fin' &&
          (!['OWNER', 'MANAGER'].includes(staff.role) ||
            !staff.permissions.includes('view_reports'))
        ) {
          return false;
        }

        const feature = TAB_FEATURES[tab];
        if (feature && entitlements && !entitlements.features[feature]) {
          return false;
        }

        return true;
      })
    : [];
  const isPos = pathname === '/app/pos';
  // Kasir di ponsel memakai tata letak aplikasi: header ringkas dan navigasi bawah; tablet/desktop tetap.
  const isPhone = useIsPhone();
  const cashier = staff?.role === 'CASHIER' && isPhone;
  const requiredFeature = Object.entries(PATH_FEATURES).find(
    ([path]) => pathname === path || pathname.startsWith(`${path}/`),
  )?.[1];
  const featureBlocked =
    Boolean(requiredFeature) &&
    Boolean(entitlements) &&
    !entitlements?.features[requiredFeature as FeatureCode];
  const featurePending = Boolean(requiredFeature) && !entitlements;

  function handleLogout() {
    logout();
    router.replace('/login');
  }

  return (
    <div className="flex h-[100dvh] w-full flex-col overflow-hidden bg-surface">
      <div className="flex min-h-0 w-full flex-1 flex-col overflow-hidden bg-surface">
        {cashier ? (
          <header className="flex items-center justify-between gap-3 bg-canvas px-4 pb-2 pt-4">
            <div className="flex min-w-0 items-center gap-3">
              <span className="flex h-11 w-11 shrink-0 items-center justify-center overflow-hidden rounded-full bg-action text-[13px] font-bold text-white">
                {store?.logoUrl ? (
                  <img src={store.logoUrl} alt="" className="h-full w-full object-cover" />
                ) : (
                  initials(brandName)
                )}
              </span>
              <div className="min-w-0">
                <p className="truncate text-[17px] font-bold leading-tight text-ink">{brandName}</p>
                {staff && (
                  <p className="truncate text-[12px] text-muted">
                    {staff.name} · {STAFF_ROLE_LABELS[staff.role]}
                  </p>
                )}
              </div>
            </div>
            <div className="flex shrink-0 items-center gap-1.5">
              {entitlements && (
                <span className="rounded-full bg-action px-3 py-1 text-[11px] font-bold text-white">
                  {entitlements.plan.name}
                </span>
              )}
              <span
                className={cn(
                  'rounded-full px-3 py-1 text-[11px] font-bold',
                  store?.operatingStatus.isOpen ? 'bg-[#e3f3ea] text-ok' : 'bg-[#fbe4e4] text-out',
                )}
              >
                {store ? (store.operatingStatus.isOpen ? 'Buka' : 'Tutup') : '...'}
              </span>
              <SwitchTenantButton />
              <button
                type="button"
                onClick={handleLogout}
                aria-label="Keluar"
                className="flex h-9 w-9 items-center justify-center rounded-full bg-surface text-ink shadow-sm transition hover:bg-soft"
              >
                <LogoutIcon className="h-[18px] w-[18px]" />
              </button>
            </div>
          </header>
        ) : (
          <>
            <header className="flex items-center justify-between gap-3 border-b border-[#f0f0ee] px-4 py-3 sm:px-5">
              <Link href="/app/home" className="flex min-w-0 items-center gap-2.5">
                <span className="flex h-7 w-7 shrink-0 items-center justify-center overflow-hidden rounded-full bg-action text-[11px] font-bold text-white">
                  {store?.logoUrl ? (
                    <img src={store.logoUrl} alt="" className="h-full w-full object-cover" />
                  ) : (
                    initials(brandName)
                  )}
                </span>
                <span className="truncate text-[14px] font-bold text-ink">{brandName}</span>
              </Link>

              <div className="flex items-center gap-1.5">
                {/* Masa trial di header (layar sm ke atas); di ponsel tetap sebagai pita di bawah header. */}
                {entitlements?.status === 'TRIAL' && (
                  <Badge
                    tone="muted"
                    className="hidden sm:inline-flex"
                    data-testid="trial-badge"
                    title={
                      entitlements.endsAt
                        ? `Berakhir ${formatDate(entitlements.endsAt)}`
                        : undefined
                    }
                  >
                    {entitlements.endsAt
                      ? `Masa trial · sisa ${trialDaysLeft(entitlements.endsAt)} hari`
                      : 'Masa trial'}
                  </Badge>
                )}
                {staff && (
                  <Badge tone="muted" className="hidden sm:inline-flex">
                    {staff.name} · {STAFF_ROLE_LABELS[staff.role]}
                  </Badge>
                )}
                {entitlements && <Badge tone="dark">{entitlements.plan.name}</Badge>}
                <Badge tone={store?.operatingStatus.isOpen ? 'ok' : 'out'}>
                  {store
                    ? store.operatingStatus.isOpen
                      ? `Buka · tutup ${store.operatingStatus.todayCloseTime ?? ''}`
                      : 'Tutup'
                    : '...'}
                </Badge>
                <SwitchTenantButton />
                <Button variant="ghost" size="sm" onClick={handleLogout}>
                  Keluar
                </Button>
              </div>
            </header>

            <nav
              aria-label="Navigasi utama"
              className="no-scrollbar flex gap-1 overflow-x-auto border-b border-[#f0f0ee] px-2 py-2 sm:px-4"
            >
              {visibleTabs.map((tab) => {
                const href = TAB_PATHS[tab];
                const active = pathname === href || pathname.startsWith(`${href}/`);

                return (
                  <Link
                    key={tab}
                    href={href}
                    className={cn(
                      'whitespace-nowrap rounded-lg px-2.5 py-1.5 text-[11px] text-muted transition hover:text-ink',
                      active && 'bg-action font-bold text-white',
                    )}
                  >
                    {STAFF_TAB_LABELS[tab]}
                  </Link>
                );
              })}
            </nav>
          </>
        )}

        {/* Status aktif tidak perlu pita pemberitahuan. */}
        {entitlements && entitlements.status !== 'ACTIVE' && (
          <div
            className={cn(
              'border-b px-4 py-2 text-[10px] sm:px-5',
              entitlements.status === 'SUSPENDED' && 'border-[#f0d6d6] bg-[#fbf3f3] text-out',
              entitlements.status === 'OVERDUE' && 'border-[#ecd9b6] bg-[#fdf8ed] text-low',
              entitlements.status === 'TRIAL' && 'border-line bg-soft text-muted sm:hidden',
              entitlements.status === 'TERMINATED' && 'border-line bg-soft text-muted',
            )}
          >
            {entitlements.status === 'SUSPENDED' && (
              <span>
                Langganan ditangguhkan. Mode baca saja; transaksi baru ditolak. Hubungi Pemilik
                untuk pembayaran.
              </span>
            )}
            {entitlements.status === 'OVERDUE' && (
              <span>
                Langganan jatuh tempo. Masa tenggang masih mengizinkan transaksi hingga{' '}
                {entitlements.graceEndsAt ?? '-'}.
              </span>
            )}
            {entitlements.status === 'TRIAL' && (
              <span>
                Masa trial ·{' '}
                {entitlements.endsAt
                  ? `sisa ${trialDaysLeft(entitlements.endsAt)} hari (berakhir ${formatDate(entitlements.endsAt)})`
                  : 'tanpa tanggal akhir'}
                . Paket {entitlements.plan.name}.
              </span>
            )}
          </div>
        )}

        <main
          className={cn(
            'flex min-h-0 flex-1 flex-col',
            cashier ? 'bg-canvas px-4 pb-3 pt-2' : 'p-3 sm:p-5 lg:p-6',
            isPos ? 'overflow-hidden' : 'overflow-y-auto',
          )}
        >
          {featurePending ? null : featureBlocked ? (
            <Card className="mx-auto mt-8 max-w-md p-6 text-center">
              <Badge tone="low">Fitur tidak tersedia</Badge>
              <h2 className="mt-3 text-[18px] font-bold">
                Fitur ini belum ada di paket {entitlements?.plan.name}
              </h2>
              <p className="mt-2 text-[11px] leading-relaxed text-muted">
                Modul ini membutuhkan fitur {requiredFeature?.toUpperCase()}. Hubungi Pemilik untuk
                meningkatkan paket.
              </p>
              <Link href="/app/pos" className="mt-4 inline-block">
                <Button variant="dark" size="sm">
                  Kembali ke Kasir
                </Button>
              </Link>
            </Card>
          ) : (
            children
          )}
        </main>

        {cashier && (
          <nav
            aria-label="Navigasi utama"
            className="grid shrink-0 border-t border-line bg-surface pb-[env(safe-area-inset-bottom)]"
            style={{
              gridTemplateColumns: `repeat(${Math.max(visibleTabs.length, 1)}, minmax(0, 1fr))`,
            }}
          >
            {visibleTabs.map((tab) => {
              const href = TAB_PATHS[tab];
              const active = pathname === href || pathname.startsWith(`${href}/`);
              return (
                <Link
                  key={tab}
                  href={href}
                  aria-current={active ? 'page' : undefined}
                  className={cn(
                    'flex flex-col items-center gap-1 py-2.5 text-[11px] transition',
                    active ? 'font-bold text-ink' : 'text-muted hover:text-ink',
                  )}
                >
                  <TabIcon tab={tab} className="h-6 w-6" />
                  {STAFF_TAB_LABELS[tab]}
                </Link>
              );
            })}
          </nav>
        )}
      </div>
    </div>
  );
}
