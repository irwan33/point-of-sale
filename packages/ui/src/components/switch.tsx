import type { InputHTMLAttributes } from 'react';

import { cn } from '../lib/cn';

export interface SwitchProps extends Omit<InputHTMLAttributes<HTMLInputElement>, 'type' | 'size'> {
  label?: string;
}

export function Switch({ className, label, ...props }: SwitchProps) {
  return (
    <label className={cn('inline-flex cursor-pointer items-center gap-2', className)}>
      <span className="relative inline-flex h-[17px] w-[30px] shrink-0 items-center">
        <input
          type="checkbox"
          role="switch"
          aria-label={label}
          className="peer sr-only"
          {...props}
        />
        <span className="h-[17px] w-[30px] rounded-full bg-[#d4d4d1] transition peer-checked:bg-action peer-disabled:opacity-40 peer-focus-visible:ring-2 peer-focus-visible:ring-[#aaa] peer-focus-visible:ring-offset-1" />
        <span className="pointer-events-none absolute left-[2px] h-[13px] w-[13px] rounded-full bg-white transition peer-checked:left-[15px]" />
      </span>
      {label && <span className="text-[11px] text-ink">{label}</span>}
    </label>
  );
}
