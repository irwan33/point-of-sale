import { ORDER_NUMBER_PREFIXES } from '../constants/channels';
import type { OrderChannel } from '../constants/channels';
import {
  ACTIVE_ORDER_STATUSES,
  NEXT_ORDER_STATUS,
  ORDER_STATUS_TRANSITIONS,
  ORDER_PAYMENT_PENDING_STATUSES,
  TERMINAL_ORDER_STATUSES,
} from '../constants/order';
import type { OrderStatus, PaymentStatus } from '../constants/order';

export function canTransitionOrderStatus(from: OrderStatus, to: OrderStatus): boolean {
  return ORDER_STATUS_TRANSITIONS[from].includes(to);
}

export function nextOrderStatus(status: OrderStatus): OrderStatus | null {
  return NEXT_ORDER_STATUS[status] ?? null;
}

export function isTerminalOrderStatus(status: OrderStatus): boolean {
  return (TERMINAL_ORDER_STATUSES as readonly OrderStatus[]).includes(status);
}

export function isActiveOrderStatus(status: OrderStatus): boolean {
  return (ACTIVE_ORDER_STATUSES as readonly OrderStatus[]).includes(status);
}

export function canCancelOrderStatus(status: OrderStatus): boolean {
  return canTransitionOrderStatus(status, 'CANCELLED');
}

export function isPaymentPending(status: PaymentStatus): boolean {
  return ORDER_PAYMENT_PENDING_STATUSES.includes(status);
}

export function formatOrderNumber(channel: OrderChannel, sequence: number): string {
  return `${ORDER_NUMBER_PREFIXES[channel]}${sequence}`;
}
