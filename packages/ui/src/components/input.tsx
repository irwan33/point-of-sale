import {
  forwardRef,
  type InputHTMLAttributes,
  type ReactNode,
  type SelectHTMLAttributes,
  type TextareaHTMLAttributes,
} from 'react';

import { cn } from '../lib/cn';

const baseField =
  'min-h-[38px] w-full rounded-xl border border-line bg-surface px-3 py-2 text-[11px] text-ink outline-none transition placeholder:text-faint focus:border-action focus:ring-2 focus:ring-[#e4dffb] disabled:cursor-not-allowed disabled:bg-soft';

export const Input = forwardRef<HTMLInputElement, InputHTMLAttributes<HTMLInputElement>>(
  ({ className, ...props }, ref) => (
    <input ref={ref} className={cn(baseField, className)} {...props} />
  ),
);

Input.displayName = 'Input';

export const Select = forwardRef<HTMLSelectElement, SelectHTMLAttributes<HTMLSelectElement>>(
  ({ className, ...props }, ref) => (
    <select ref={ref} className={cn(baseField, className)} {...props} />
  ),
);

Select.displayName = 'Select';

export const Textarea = forwardRef<
  HTMLTextAreaElement,
  TextareaHTMLAttributes<HTMLTextAreaElement>
>(({ className, ...props }, ref) => (
  <textarea ref={ref} className={cn(baseField, 'min-h-20 resize-y', className)} {...props} />
));

Textarea.displayName = 'Textarea';

export function Field({
  label,
  hint,
  error,
  children,
  className,
}: {
  label?: ReactNode;
  hint?: ReactNode;
  error?: ReactNode;
  children: ReactNode;
  className?: string;
}) {
  return (
    <label className={cn('block', className)}>
      {label && <span className="mb-1 block text-[10px] font-semibold text-muted">{label}</span>}
      {children}
      {hint && !error && <span className="mt-1 block text-[10px] text-faint">{hint}</span>}
      {error && <span className="mt-1 block text-[10px] text-out">{error}</span>}
    </label>
  );
}
