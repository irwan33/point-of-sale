import type { ReactNode } from 'react';

import { cn } from '../lib/cn';

export function KpiCard({
  label,
  value,
  hint,
  className,
}: {
  label: ReactNode;
  value: ReactNode;
  hint?: ReactNode;
  className?: string;
}) {
  return (
    <div className={cn('rounded-2xl border border-line bg-surface px-3.5 py-3 shadow-soft', className)}>
      <small className="block text-[10px] text-muted">{label}</small>
      <b className="mt-1 block text-[20px] font-bold leading-tight text-ink">{value}</b>
      {hint && <span className="mt-1 block text-[10px] text-faint">{hint}</span>}
    </div>
  );
}
