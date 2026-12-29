export interface ShippingHandover {
  id: string;
  date: string;
  amount: number;
  note: string;
  createdByName: string | null;
  createdAt: string;
  voidedAt: string | null;
  voidReason: string | null;
  voidedByName: string | null;
}

export interface ShippingReportDay {
  date: string;
  received: number;
  returned: number;
  handedOver: number;
  orderCount: number;
}

/** closingBalance = openingBalance + received - returned - handedOver; boleh negatif. */
export interface ShippingReport {
  from: string;
  to: string;
  openingBalance: number;
  received: number;
  returned: number;
  handedOver: number;
  closingBalance: number;
  orderCount: number;
  days: ShippingReportDay[];
}
