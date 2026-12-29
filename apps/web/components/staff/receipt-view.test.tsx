import { cleanup, render, screen } from '@testing-library/react';
import React from 'react';
import { afterEach, describe, expect, it } from 'vitest';

import type { ReceiptResponse } from '@/lib/types';

import { ReceiptView } from './receipt-view';

afterEach(cleanup);

const item = (id: string, name: string, note: string) => ({
  id,
  productId: id,
  name,
  unitPrice: 90000,
  quantity: 1,
  note,
  lineTotal: 90000,
  createdAt: '2026-12-29T10:00:00.000Z',
  modifiers: [],
});

const data = {
  order: {
    orderNo: 'POS-1',
    createdAt: '2026-12-29T10:00:00.000Z',
    typeLabel: 'Dine in',
    tableName: null,
    items: [item('a', 'Steak Sirloin', 'tanpa bawang'), item('b', 'Es Teh', '')],
    subtotal: 180000,
    discountAmount: 0,
    serviceAmount: 0,
    taxAmount: 0,
    roundingAmount: 0,
    total: 180000,
    paymentStatusLabel: 'Lunas',
    paymentMethodLabel: 'Tunai',
  },
  store: { name: 'Toko', address: '', city: '', phone: '', email: '', logoUrl: null },
  receipt: null,
  printedAt: '2026-12-29T10:00:00.000Z',
} as unknown as ReceiptResponse;

describe('ReceiptView: catatan item', () => {
  it('mencetak "Catatan: ..." hanya di bawah item bercatatan', () => {
    render(<ReceiptView data={data} />);
    expect(screen.getAllByText(/^Catatan:/)).toHaveLength(1);
    const noted = screen.getByText(/Steak Sirloin/).closest('div')!.parentElement!;
    expect(noted).toHaveTextContent('Catatan: tanpa bawang');
    const plain = screen.getByText(/Es Teh/).closest('div')!.parentElement!;
    expect(plain).not.toHaveTextContent('Catatan');
  });
});
