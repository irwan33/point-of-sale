import type { HTMLAttributes } from 'react';

import { cn } from '../lib/cn';

export type BadgeTone = 'default' | 'ok' | 'low' | 'out' | 'dark' | 'muted';

const toneClasses: Record<BadgeTone, string> = {
  default: 'border-line text-[#555]',
  ok: 'border-[#bfe0cf] text-ok',
  low: 'border-[#ecd9b6] text-low',
  out: 'border-[#ecc4c4] text-out',
  dark: 'border-action bg-action text-white',
  muted: 'border-line bg-soft text-muted',
};

export interface BadgeProps extends HTMLAttributes<HTMLSpanElement> {
  tone?: BadgeTone;
}

export function Badge({ className, tone = 'default', ...props }: BadgeProps) {
  return (
    <span
      className={cn(
        'inline-flex items-center whitespace-nowrap rounded-[5px] border px-1.5 py-1 text-[9px] font-bold leading-none',
        toneClasses[tone],
        className,
      )}
      {...props}
    />
  );
}

export function StatusBadge({
  label,
  tone = 'default',
  className,
}: {
  label: string;
  tone?: BadgeTone;
  className?: string;
}) {
  return (
    <Badge tone={tone} className={className}>
      {label}
    </Badge>
  );
}
