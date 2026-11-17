'use client';

import { ADMIN_ROLE_LABELS } from '@pos/shared';
import { Badge, Button, cn } from '@pos/ui';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import type { ReactNode } from 'react';

import { useAdminAuth } from './admin-auth-provider';

const NAV = [
  { href: '/dashboard', label: 'Ringkasan', enabled: true },
  { href: '/tenants', label: 'Tenant', enabled: true },
  { href: '/plans', label: 'Paket & fitur', enabled: true },
  { href: '/invoices', label: 'Tagihan', enabled: true },
  { href: '/bank-accounts', label: 'Rekening', enabled: true },
  { href: '/onboarding', label: 'Onboarding', enabled: false },
  { href: '/support', label: 'Dukungan', enabled: false },
  { href: '/audit', label: 'Audit & tim', enabled: false },
];

export function AdminShell({ children }: { children: ReactNode }) {
  const { admin, logout } = useAdminAuth();
  const pathname = usePathname();
  const router = useRouter();

  async function handleLogout() {
    await logout();
    router.replace('/login');
  }

  return (
    <div className="min-h-screen bg-canvas">
      <div className="mx-auto flex min-h-screen max-w-[1440px] flex-col min-[801px]:flex-row">
        <aside className="fixed inset-y-0 left-0 z-20 w-[220px] overflow-y-auto border-r border-line bg-surface p-4 max-[800px]:static max-[800px]:w-full max-[800px]:border-b max-[800px]:border-r-0">
          <div className="mb-5 flex items-center gap-2.5 px-1.5 max-[800px]:hidden">
            <span className="flex h-7 w-7 items-center justify-center rounded-full bg-action text-[11px] font-bold text-white">
              K
            </span>
            <div>
              <b className="block text-[13px] leading-tight">Admin Tenant</b>
              <span className="text-[9px] text-muted">Kasir CRM HPP</span>
            </div>
          </div>

          <nav className="flex flex-col gap-1 max-[800px]:flex-row max-[800px]:overflow-x-auto max-[800px]:pb-1">
            {NAV.map((item) =>
              item.enabled ? (
                <Link
                  key={item.href}
                  href={item.href}
                  className={cn(
                    'mb-0.5 flex items-center justify-between rounded-lg px-2.5 py-2 text-[12px] text-muted transition hover:text-ink max-[800px]:mb-0 max-[800px]:whitespace-nowrap',
                    pathname === item.href && 'bg-action font-bold text-white',
                  )}
                >
                  {item.label}
                </Link>
              ) : (
                <span
                  key={item.href}
                  className="mb-0.5 flex items-center justify-between rounded-lg px-2.5 py-2 text-[12px] text-faint max-[800px]:mb-0 max-[800px]:whitespace-nowrap"
                  title="Tersedia pada fase berikutnya"
                >
                  {item.label}
                  <span className="text-[8px] max-[800px]:hidden">soon</span>
                </span>
              ),
            )}
          </nav>

          <div className="mt-4 hidden border-t border-line pt-4 text-[10px] leading-relaxed text-muted min-[801px]:block">
            Modul onboarding, dukungan, dan audit akan tersedia pada fase berikutnya.
          </div>
        </aside>

        <div className="min-w-0 flex-1 bg-canvas max-[800px]:pt-0 min-[801px]:ml-[220px]">
          <header className="flex items-center justify-between gap-3 border-b border-line bg-surface px-5 py-3">
            <div>
              <b className="block text-[13px]">Dashboard Tenant</b>
              <span className="text-[10px] text-muted">{admin?.email ?? 'Admin internal'}</span>
            </div>
            <div className="flex items-center gap-2">
              {admin && (
                <>
                  <Badge tone="muted">{admin.name}</Badge>
                  <Badge
                    tone={admin.role === 'ADMIN' ? 'dark' : admin.role === 'FINANCE' ? 'ok' : 'low'}
                  >
                    {ADMIN_ROLE_LABELS[admin.role]}
                  </Badge>
                </>
              )}
              <Button size="sm" variant="ghost" onClick={() => void handleLogout()}>
                Keluar
              </Button>
            </div>
          </header>

          <main className="p-5 max-[800px]:p-3">{children}</main>
        </div>
      </div>
    </div>
  );
}
