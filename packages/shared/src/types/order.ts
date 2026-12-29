export interface OrderTotalsInput {
  subtotal: number;
  discountPercent: number;
  serviceRate: number;
  taxRate: number;
  rounding: number;
  /** Service fee online food yang diisi kasir; bila ada, menggantikan service toko dan tidak dikenai pajak. */
  serviceFee?: ServiceFee | null;
  /** Ongkir (Rupiah bulat) pesanan Delivery; ditambahkan setelah pajak, sebelum pembulatan. */
  shippingAmount?: number;
}

export interface ServiceFee {
  type: 'AMOUNT' | 'PERCENT';
  value: number;
}

export interface OrderTotals {
  subtotal: number;
  discountAmount: number;
  serviceAmount: number;
  taxAmount: number;
  roundingAmount: number;
  total: number;
}

export interface PricedLine {
  unitPrice: number;
  quantity: number;
}

export interface OrderLineSummary {
  name: string;
  quantity: number;
  note: string;
  modifierNames: string[];
}
