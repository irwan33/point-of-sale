export interface OrderTotalsInput {
  subtotal: number;
  discountPercent: number;
  serviceRate: number;
  taxRate: number;
  rounding: number;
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
