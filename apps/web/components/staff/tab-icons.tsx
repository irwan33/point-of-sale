import type { StaffTab } from '@pos/shared';
import type { ReactNode } from 'react';

// Ikon garis 24px untuk navigasi bawah kasir; dekoratif (label teks ada di sebelahnya).
const paths: Partial<Record<StaffTab, ReactNode>> = {
  pos: (
    <>
      <rect x="4" y="10" width="16" height="10" rx="2" />
      <path d="M7 10V5h10v5M8 14h2M14 14h2M8 17h8" />
    </>
  ),
  orders: (
    <>
      <path d="M6 3h12v18l-3-2-3 2-3-2-3 2z" />
      <path d="M9 8h6M9 12h6M9 16h3" />
    </>
  ),
  kds: <path d="M7 3v8M5 3v5a2 2 0 0 0 4 0V3M7 11v10M17 3c-2 2-2 6 0 8v10" />,
  tables: (
    <>
      <rect x="4" y="4" width="6" height="6" rx="1" />
      <rect x="14" y="4" width="6" height="6" rx="1" />
      <rect x="4" y="14" width="6" height="6" rx="1" />
      <path d="M14 14h2v2M20 14v6h-4M17 18h0" />
    </>
  ),
};

export function TabIcon({ tab, className }: { tab: StaffTab; className?: string }) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      className={className}
    >
      {paths[tab] ?? <circle cx="12" cy="12" r="7" />}
    </svg>
  );
}

export function LogoutIcon({ className }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      className={className}
    >
      <path d="M14 4h4a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2h-4M10 16l-4-4 4-4M6 12h10" />
    </svg>
  );
}
