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
          <header className="flex items-center justify-between gap-3 border-b border-line bg-surface px-4 pb-3 pt-4">
            <div className="flex min-w-0 items-center gap-3">
              <span className="flex h-11 w-11 shrink-0 items-center justify-center overflow-hidden rounded-xl bg-gradient-to-br from-[#8b7ce8] to-[#5a49c2] text-[13px] font-bold text-white shadow-lift">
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
                <span className="rounded-full bg-[#ddd7fb] px-3 py-1 text-[11px] font-bold text-[#4a3fa8]">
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
                className="flex h-9 w-9 items-center justify-center rounded-full border border-line bg-surface text-[#4a3fa8] shadow-soft transition hover:border-[#cfc7f2]"
              >
                <LogoutIcon className="h-[18px] w-[18px]" />
              </button>
            </div>
          </header>
        ) : (
          <>
            <header className="flex items-center justify-between gap-3 px-4 pb-2 pt-4 sm:px-6">
              <Link href="/app/home" className="flex min-w-0 items-center gap-3">
                <span className="flex h-11 w-11 shrink-0 items-center justify-center overflow-hidden rounded-xl bg-gradient-to-br from-[#8b7ce8] to-[#5a49c2] text-[14px] font-bold text-white shadow-lift">
                  {store?.logoUrl ? (
                    <img src={store.logoUrl} alt="" className="h-full w-full object-cover" />
                  ) : (
                    initials(brandName)
                  )}
                </span>
                <span className="min-w-0">
                  <span className="flex items-center gap-2">
                    <span className="truncate text-[19px] font-bold leading-tight text-ink">
                      {brandName}
                    </span>
                    <span
                      className={cn(
                        'hidden shrink-0 rounded-full px-2.5 py-0.5 text-[11px] font-semibold sm:inline',
                        store?.operatingStatus.isOpen
                          ? 'bg-[#e3f3ea] text-ok'
                          : 'bg-[#fbe4e4] text-out',
                      )}
                    >
                      {store
                        ? store.operatingStatus.isOpen
                          ? `Buka · Tutup ${store.operatingStatus.todayCloseTime ?? ''}`
                          : 'Tutup'
                        : '...'}
                    </span>
                  </span>
                  {staff && (
                    <span className="block truncate text-[12px] text-muted">
                      {staff.name === STAFF_ROLE_LABELS[staff.role]
                        ? staff.name
                        : `${staff.name} · ${STAFF_ROLE_LABELS[staff.role]}`}
                      {' · Mode Kasir Aktif'}
                    </span>
                  )}
                </span>
              </Link>

              <div className="flex shrink-0 items-center gap-2">
                {entitlements && (
                  <span
                    className="hidden rounded-full bg-[#ddd7fb] px-3 py-1 text-[11px] font-semibold text-[#4a3fa8] sm:inline"
                    data-testid="plan-badge"
                    title={
                      entitlements.status === 'TRIAL' && entitlements.endsAt
                        ? `Trial berakhir ${formatDate(entitlements.endsAt)}`
                        : undefined
                    }
                  >
                    {entitlements.plan.name}
                    {entitlements.status === 'TRIAL' &&
                      (entitlements.endsAt
                        ? ` · Trial ${trialDaysLeft(entitlements.endsAt)} hari`
                        : ' · Trial')}
                  </span>
                )}
                <SwitchTenantButton />
                <button
                  type="button"
                  onClick={handleLogout}
                  aria-label="Keluar"
                  className="flex items-center gap-1.5 rounded-full border border-line bg-surface px-3.5 py-2 text-[13px] font-semibold text-[#4a3fa8] shadow-soft transition hover:border-[#cfc7f2]"
                >
                  <LogoutIcon className="h-4 w-4" />
                  <span className="hidden sm:inline">Keluar</span>
                </button>
              </div>
            </header>

            <div className="border-b border-line px-3 pb-3 sm:px-5">
            <nav
              aria-label="Navigasi utama"
              className="no-scrollbar flex w-fit max-w-full gap-1 overflow-x-auto rounded-full bg-[#f1eefb] p-1"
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
                      'whitespace-nowrap rounded-full px-3.5 py-1.5 text-[14px] transition',
                      active
                        ? 'bg-gradient-to-b from-[#8b7ce8] to-action font-semibold text-white shadow-lift'
                        : 'text-ink hover:bg-surface',
                    )}
                  >
                    {STAFF_TAB_LABELS[tab]}
                  </Link>
                );
              })}
            </nav>
            </div>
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
            cashier ? 'bg-canvas px-4 pb-3 pt-2' : 'bg-canvas p-3 sm:p-5 lg:p-6',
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
                    active
                      ? 'bg-gradient-to-b from-[#8b7ce8] to-action font-bold text-white'
                      : 'text-ink hover:text-action',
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
