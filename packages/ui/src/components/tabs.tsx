import type { ReactNode } from 'react';

import { cn } from '../lib/cn';

export interface TabItem<T extends string = string> {
  value: T;
  label: ReactNode;
  count?: number;
}

export interface TabsProps<T extends string = string> {
  items: Array<TabItem<T>>;
  value: T;
  onChange: (value: T) => void;
  variant?: 'pill' | 'underline' | 'chips';
  className?: string;
  ariaLabel?: string;
}

export function Tabs<T extends string>({
  items,
  value,
  onChange,
  variant = 'pill',
  className,
  ariaLabel = 'Navigasi tab',
}: TabsProps<T>) {
  if (variant === 'underline') {
    return (
      <div
        role="tablist"
        aria-label={ariaLabel}
        className={cn('flex gap-1 border-b border-line', className)}
      >
        {items.map((item) => (
          <button
            key={item.value}
            type="button"
            role="tab"
            aria-selected={item.value === value}
            onClick={() => onChange(item.value)}
            className={cn(
              'flex items-center gap-1.5 border-b-2 px-3 py-2 text-[11px] transition',
              item.value === value
                ? 'border-action font-bold text-ink'
                : 'border-transparent text-muted hover:text-ink',
            )}
          >
            {item.label}
            {item.count !== undefined && item.count > 0 && (
              <span className="rounded-full bg-out px-1.5 py-0.5 text-[9px] font-bold text-white">
                {item.count}
              </span>
            )}
          </button>
        ))}
      </div>
    );
  }

  if (variant === 'chips') {
    return (
      <div
        role="tablist"
        aria-label={ariaLabel}
        className={cn('flex gap-1.5 overflow-x-auto pb-1', className)}
      >
        {items.map((item) => (
          <button
            key={item.value}
            type="button"
            role="tab"
            aria-selected={item.value === value}
            onClick={() => onChange(item.value)}
            className={cn(
              'whitespace-nowrap rounded-full border px-3 py-1.5 text-[10px] transition',
              item.value === value
                ? 'border-transparent bg-accent font-semibold text-[#4a3fa8]'
                : 'border-line bg-surface text-ink hover:border-[#cfc7f2]',
            )}
          >
            {item.label}
            {item.count !== undefined && (
              <span className="ml-1.5 text-[9px] opacity-70">{item.count}</span>
            )}
          </button>
        ))}
      </div>
    );
  }

  return (
    <div
      role="tablist"
      aria-label={ariaLabel}
      className={cn('flex w-fit max-w-full gap-1 overflow-x-auto rounded-full bg-surface p-1 shadow-soft', className)}
    >
      {items.map((item) => (
        <button
          key={item.value}
          type="button"
          role="tab"
          aria-selected={item.value === value}
          onClick={() => onChange(item.value)}
          className={cn(
            'flex items-center gap-1.5 whitespace-nowrap rounded-full px-3 py-1.5 text-[11px] transition',
            item.value === value
              ? 'bg-gradient-to-b from-[#8b7ce8] to-action font-bold text-white shadow-lift'
              : 'text-muted hover:text-ink',
          )}
        >
          {item.label}
          {item.count !== undefined && item.count > 0 && (
            <span className="rounded-full bg-out px-1.5 py-0.5 text-[9px] font-bold text-white">
              {item.count}
            </span>
          )}
        </button>
      ))}
    </div>
  );
}
