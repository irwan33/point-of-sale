import type { IngredientStatus, OrderStatus, PaymentStatus } from '@pos/shared';
import type { BadgeTone } from '@pos/ui';

import type { ProductStockStatus } from './types';

export function orderStatusTone(status: OrderStatus): BadgeTone {
  switch (status) {
    case 'PENDING_CONFIRMATION':
      return 'low';
    case 'CONFIRMED':
    case 'PREPARING':
    case 'READY':
      return 'dark';
    case 'COMPLETED':
      return 'ok';
    case 'CANCELLED':
      return 'out';
  }
}

export function paymentStatusTone(status: PaymentStatus): BadgeTone {
  switch (status) {
    case 'PAID':
      return 'ok';
    case 'FAILED':
    case 'REFUNDED':
      return 'out';
    case 'UNPAID':
    case 'PENDING':
      return 'low';
  }
}

export function ingredientStatusTone(status: IngredientStatus): BadgeTone {
  switch (status) {
    case 'SAFE':
      return 'ok';
    case 'LOW':
      return 'low';
    case 'OUT':
      return 'out';
  }
}

export function productStatusTone(status: ProductStockStatus): BadgeTone {
  switch (status) {
    case 'AVAILABLE':
      return 'ok';
    case 'LOW':
    case 'SETUP':
      return 'low';
    case 'OUT':
      return 'out';
  }
}

export function tableStatusTone(code: string): BadgeTone {
  switch (code) {
    case 'BILL':
    case 'CALL':
    case 'PENDING_CONFIRMATION':
    case 'UNPAID':
      return 'low';
    case 'READY_TO_CLOSE':
      return 'ok';
    case 'BUSY':
      return 'dark';
    default:
      return 'default';
  }
}

export function channelStatusTone(status: 'OK' | 'FAIL'): BadgeTone {
  return status === 'OK' ? 'ok' : 'out';
}

export function formatDateTime(value: string | Date): string {
  const date = typeof value === 'string' ? new Date(value) : value;
  return new Intl.DateTimeFormat('id-ID', {
    day: '2-digit',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).format(date);
}

export function formatTime(value: string | Date): string {
  const date = typeof value === 'string' ? new Date(value) : value;
  return new Intl.DateTimeFormat('id-ID', {
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).format(date);
}

export function formatDate(value: string | Date): string {
  const date = typeof value === 'string' ? new Date(value) : value;
  return new Intl.DateTimeFormat('id-ID', {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
  }).format(date);
}

export function initials(name: string): string {
  return (
    name
      .trim()
      .split(/\s+/)
      .slice(0, 2)
      .map((word) => word[0] ?? '')
      .join('')
      .toUpperCase() || 'KS'
  );
}

export function greeting(): string {
  const hour = new Date().getHours();
  if (hour < 11) {
    return 'Selamat pagi';
  }
  if (hour < 15) {
    return 'Selamat siang';
  }
  if (hour < 18) {
    return 'Selamat sore';
  }
  return 'Selamat malam';
}

export function formatCountdown(target: string | null): string {
  if (!target) {
    return '';
  }

  const remaining = Math.max(0, new Date(target).getTime() - Date.now());
  const seconds = Math.round(remaining / 1000);
  const minutes = Math.floor(seconds / 60);
  return `${minutes}:${String(seconds % 60).padStart(2, '0')}`;
}

/** Sisa hari trial dibulatkan ke atas (hari terakhir dihitung 1), minimal 0. */
export function trialDaysLeft(endsAt: string, now: Date = new Date()): number {
  return Math.max(0, Math.ceil((new Date(endsAt).getTime() - now.getTime()) / 86_400_000));
}
