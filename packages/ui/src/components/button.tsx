import { forwardRef, type ButtonHTMLAttributes } from 'react';

import { cn } from '../lib/cn';

export type ButtonVariant = 'default' | 'dark' | 'danger' | 'ghost' | 'soft';
export type ButtonSize = 'sm' | 'md' | 'icon';

const variantClasses: Record<ButtonVariant, string> = {
  default: 'border border-line bg-surface text-ink hover:border-[#c9c9c6]',
  dark: 'border border-action bg-action text-white hover:bg-hover',
  danger: 'border border-line bg-surface text-out hover:border-[#ecc4c4]',
  ghost: 'border border-transparent bg-transparent text-muted hover:text-ink',
  soft: 'border border-line bg-soft text-ink hover:border-[#c9c9c6]',
};

const sizeClasses: Record<ButtonSize, string> = {
  sm: 'h-[30px] px-3 text-[10px]',
  md: 'h-[38px] px-4 text-[11px]',
  icon: 'h-[30px] w-[30px] p-0 text-[12px]',
};

export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: ButtonVariant;
  size?: ButtonSize;
}

export const Button = forwardRef<HTMLButtonElement, ButtonProps>(
  ({ className, variant = 'default', size = 'md', type = 'button', ...props }, ref) => (
    <button
      ref={ref}
      type={type}
      className={cn(
        'inline-flex items-center justify-center gap-1.5 rounded-lg font-semibold transition disabled:cursor-not-allowed disabled:border-[#d7d7d4] disabled:bg-[#d7d7d4] disabled:text-[#8c8c87]',
        variantClasses[variant],
        sizeClasses[size],
        className,
      )}
      {...props}
    />
  ),
);

Button.displayName = 'Button';
