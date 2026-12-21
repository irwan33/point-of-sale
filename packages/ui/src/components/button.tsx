import { forwardRef, type ButtonHTMLAttributes } from 'react';

import { cn } from '../lib/cn';

export type ButtonVariant = 'default' | 'dark' | 'danger' | 'ghost' | 'soft' | 'success';
export type ButtonSize = 'sm' | 'md' | 'icon';

const variantClasses: Record<ButtonVariant, string> = {
  default: 'border border-line bg-surface text-[#4a3fa8] shadow-soft hover:border-[#cfc7f2]',
  dark: 'border border-transparent bg-gradient-to-b from-[#8b7ce8] to-action text-white shadow-lift hover:to-hover',
  danger: 'border border-line bg-surface text-out shadow-soft hover:border-[#efc3cc] hover:bg-[#fdf3f5]',
  ghost: 'border border-transparent bg-transparent text-muted hover:text-ink',
  soft: 'border border-transparent bg-[#d9d3fb] text-[#4a3fa8] hover:bg-[#cdc5f8]',
  success: 'border border-transparent bg-[#127a5c] text-white hover:bg-[#0e664c]',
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
        'inline-flex items-center justify-center gap-1.5 rounded-full font-semibold transition disabled:cursor-not-allowed disabled:border-transparent disabled:bg-none disabled:bg-[#ebe8f5] disabled:text-[#a5a1bb] disabled:shadow-none',
        variantClasses[variant],
        sizeClasses[size],
        className,
      )}
      {...props}
    />
  ),
);

Button.displayName = 'Button';
