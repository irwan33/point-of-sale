import type { ReactNode } from 'react';

import { cn } from '../lib/cn';

export function EmptyState({
  title,
  description,
  action,
  className,
}: {
  title?: ReactNode;
  description?: ReactNode;
  action?: ReactNode;
  className?: string;
}) {
  return (
    <div className={cn('px-2 py-8 text-center text-[11px] leading-relaxed text-muted', className)}>
      {title && <strong className="mb-1 block text-[12px] text-[#555]">{title}</strong>}
      {description}
      {action && <div className="mt-3 flex justify-center">{action}</div>}
    </div>
  );
}
