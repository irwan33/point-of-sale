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

describe('ReceiptView: pilihan per grup', () => {
  it('mencetak pilihan per grup termasuk Rp0; baris lama tanpa grup tampil "+ nama"', () => {
    const grouped = {
      ...data,
      order: {
        ...data.order,
        items: [
          {
            ...item('a', 'Steak Sirloin', ''),
            modifiers: [
              { id: 'm1', modifierId: 'bp', name: 'Black pepper', price: 0, groupName: 'Saus steak' },
              { id: 'm2', modifierId: 'sp', name: 'SP', price: 0, groupName: 'Sambal' },
              { id: 'm3', modifierId: 'p', name: 'P', price: 0, groupName: 'Sambal' },
              { id: 'm4', modifierId: 'up', name: 'Upgrade saus', price: 7000, groupName: null },
            ],
          },
          { ...item('b', 'Es Teh', ''), modifiers: [{ id: 'm5', modifierId: 'x', name: 'Less sugar', price: 0 }] },
        ],
      },
    } as unknown as ReceiptResponse;
    render(<ReceiptView data={grouped} />);
    expect(screen.getByText('Saus steak: Black pepper')).toBeInTheDocument();
    expect(screen.getByText('Sambal: SP, P')).toBeInTheDocument();
    expect(screen.getByText('+ Upgrade saus')).toBeInTheDocument();
    expect(screen.getByText('+ Less sugar')).toBeInTheDocument();
  });
});

describe('ReceiptView: ongkir (P-011a)', () => {
  it('ongkir > 0 tampil sebagai baris sendiri, terpisah dari layanan dan pajak', () => {
    const withShipping = {
      ...data,
      order: { ...data.order, serviceAmount: 5000, taxAmount: 9000, shippingAmount: 12000, total: 206000 },
    } as unknown as ReceiptResponse;
    render(<ReceiptView data={withShipping} />);
    expect(screen.getByText('Ongkir').parentElement).toHaveTextContent(/Ongkir\s*Rp\s?12\.000/);
    expect(screen.getByText('Pajak').parentElement).toHaveTextContent(/^Pajak\s*Rp\s?9\.000$/);
  });

  it('ongkir 0 tidak menampilkan baris Ongkir', () => {
    render(<ReceiptView data={{ ...data, order: { ...data.order, shippingAmount: 0 } } as ReceiptResponse} />);
    expect(screen.queryByText('Ongkir')).not.toBeInTheDocument();
  });
});
