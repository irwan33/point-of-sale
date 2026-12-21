import type { ReactNode } from 'react';

import { cn } from '../lib/cn';

export function Spinner({ className }: { className?: string }) {
  return (
    <span
      role="status"
      aria-label="Memuat"
      className={cn(
        'inline-block h-4 w-4 animate-spin rounded-full border-2 border-line border-t-action',
        className,
      )}
    />
  );
}

export function LoadingState({ label = 'Memuat data...' }: { label?: string }) {
  return (
    <div className="flex items-center justify-center gap-2 py-10 text-[11px] text-muted">
      <Spinner />
      <span>{label}</span>
    </div>
  );
}

export function ErrorState({
  title = 'Gagal memuat data',
  description,
  action,
}: {
  title?: string;
  description?: ReactNode;
  action?: ReactNode;
}) {
  return (
    <div className="rounded-2xl border border-[#f3d3da] bg-[#fdf3f5] px-4 py-5 text-center">
      <p className="text-[12px] font-bold text-out">{title}</p>
      {description && <p className="mt-1 text-[11px] text-[#8c5a5a]">{description}</p>}
      {action && <div className="mt-3 flex justify-center">{action}</div>}
    </div>
  );
}

export function Skeleton({ className }: { className?: string }) {
  return <div className={cn('animate-pulse rounded-lg bg-soft', className)} />;
}
