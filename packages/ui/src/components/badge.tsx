import type { HTMLAttributes } from 'react';

import { cn } from '../lib/cn';

export type BadgeTone = 'default' | 'ok' | 'low' | 'out' | 'dark' | 'muted';

const toneClasses: Record<BadgeTone, string> = {
  default: 'border-line bg-surface text-muted',
  ok: 'border-transparent bg-[#e3f4ea] text-ok',
  low: 'border-transparent bg-[#fdf0d6] text-low',
  out: 'border-transparent bg-[#fbe4e9] text-out',
  dark: 'border-transparent bg-action text-white',
  muted: 'border-transparent bg-accent text-[#5b4fb8]',
};

export interface BadgeProps extends HTMLAttributes<HTMLSpanElement> {
  tone?: BadgeTone;
}

export function Badge({ className, tone = 'default', ...props }: BadgeProps) {
  return (
    <span
      className={cn(
        'inline-flex items-center whitespace-nowrap rounded-full border px-2.5 py-1 text-[9px] font-bold leading-none',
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
