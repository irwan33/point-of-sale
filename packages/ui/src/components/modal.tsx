'use client';

import { useEffect, useRef, type ReactNode } from 'react';
import { createPortal } from 'react-dom';

import { cn } from '../lib/cn';

const sizeClasses = {
  sm: 'max-w-sm',
  md: 'max-w-md',
  lg: 'max-w-2xl',
  xl: 'max-w-4xl',
};

export interface ModalProps {
  open: boolean;
  onClose: () => void;
  title?: ReactNode;
  description?: ReactNode;
  children: ReactNode;
  footer?: ReactNode;
  size?: keyof typeof sizeClasses;
  closeOnBackdrop?: boolean;
  /** `bottom`: lembar dari bawah layar (mobile), di layar lebar tetap di tengah. */
  placement?: 'center' | 'bottom';
  /** Nama dialog untuk pembaca layar bila judul tidak berupa teks. */
  label?: string;
}

export function Modal({
  open,
  onClose,
  title,
  description,
  children,
  footer,
  size = 'md',
  closeOnBackdrop = true,
  placement = 'center',
  label,
}: ModalProps) {
  const dialogRef = useRef<HTMLDivElement>(null);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  useEffect(() => {
    if (!open) {
      return;
    }

    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    dialogRef.current?.focus();

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        onCloseRef.current();
      }
    };

    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.body.style.overflow = previousOverflow;
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [open]);

  if (!open || typeof document === 'undefined') {
    return null;
  }

  return createPortal(
    <div
      className={cn(
        'fixed inset-0 z-50 flex justify-center',
        placement === 'bottom'
          ? 'items-end sm:items-center sm:p-4'
          : 'items-center overflow-y-auto p-4',
      )}
    >
      <button
        type="button"
        aria-label="Tutup dialog"
        className="absolute inset-0 cursor-default bg-[#2a2450]/35 backdrop-blur-[2px]"
        onClick={() => {
          if (closeOnBackdrop) {
            onClose();
          }
        }}
      />
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-label={label ?? (typeof title === 'string' ? title : 'Dialog')}
        tabIndex={-1}
        className={cn(
          'relative w-full border border-line bg-surface p-5 shadow-[0_24px_60px_-20px_rgba(60,46,140,0.35)] outline-none',
          placement === 'bottom'
            ? 'max-h-[92dvh] overflow-y-auto rounded-t-[28px] pt-3 sm:rounded-[28px]'
            : 'my-auto rounded-[24px]',
          sizeClasses[size],
        )}
      >
        {placement === 'bottom' && (
          <div aria-hidden="true" className="mx-auto mb-4 h-1.5 w-12 rounded-full bg-line" />
        )}
        {(title || description) && (
          <div className="mb-4">
            {title && <h2 className="text-[17px] font-bold tracking-tight text-ink">{title}</h2>}
            {description && (
              <p className="mt-1 text-[11px] leading-relaxed text-muted">{description}</p>
            )}
          </div>
        )}
        {children}
        {footer && <div className="mt-4 flex gap-2">{footer}</div>}
      </div>
    </div>,
    document.body,
  );
}
