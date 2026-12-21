import type { HTMLAttributes, ReactNode } from 'react';

import { cn } from '../lib/cn';

export function Card({ className, ...props }: HTMLAttributes<HTMLDivElement>) {
  return <div className={cn('rounded-2xl border border-line bg-surface shadow-soft', className)} {...props} />;
}

export function SectionCard({
  title,
  description,
  action,
  children,
  className,
}: {
  title?: ReactNode;
  description?: ReactNode;
  action?: ReactNode;
  children: ReactNode;
  className?: string;
}) {
  return (
    <Card className={cn('p-3.5', className)}>
      {(title || description || action) && (
        <div className="mb-2.5 flex items-start justify-between gap-3">
          <div>
            {title && <h3 className="text-[12px] font-bold text-ink">{title}</h3>}
            {description && <p className="mt-0.5 text-[10px] text-muted">{description}</p>}
          </div>
          {action}
        </div>
      )}
      {children}
    </Card>
  );
}
