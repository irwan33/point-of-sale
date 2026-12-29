import type { OrderTotals, OrderTotalsInput, PricedLine } from '../types/order';

export function roundTo(value: number, step: number): number {
  if (step <= 0) {
    return value;
  }

  return Math.round(value / step) * step;
}

export function computeOrderTotals(input: OrderTotalsInput): OrderTotals {
  const subtotal = Math.max(0, input.subtotal);
  const discountAmount = Math.round((subtotal * input.discountPercent) / 100);
  const netSubtotal = subtotal - discountAmount;
  const fee = input.serviceFee;
  const serviceAmount = fee
    ? Math.round(fee.type === 'PERCENT' ? (netSubtotal * fee.value) / 100 : fee.value)
    : Math.round((netSubtotal * input.serviceRate) / 100);
  const taxAmount = Math.round(((netSubtotal + (fee ? 0 : serviceAmount)) * input.taxRate) / 100);
  // Ongkir titipan kurir: tidak kena diskon, layanan, atau pajak; ikut dibulatkan bersama total.
  const beforeRounding = netSubtotal + serviceAmount + taxAmount + (input.shippingAmount ?? 0);
  const total = roundTo(beforeRounding, input.rounding);
  const roundingAmount = total - beforeRounding;

  return {
    subtotal,
    discountAmount,
    serviceAmount,
    taxAmount,
    roundingAmount,
    total,
  };
}

export function sumLineTotals(lines: readonly PricedLine[]): number {
  return lines.reduce((total, line) => total + line.unitPrice * line.quantity, 0);
}

export function formatIDR(value: number): string {
  const rounded = Math.round(value);
  return `Rp${rounded.toLocaleString('id-ID')}`;
}

export function formatNumberID(value: number): string {
  return value.toLocaleString('id-ID');
}

export function toSafeInteger(value: number): number {
  return Math.round(Number.isFinite(value) ? value : 0);
}
