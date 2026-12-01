import type {
  InvoiceStatus,
  NotificationType,
  SubscriptionPaymentMethod,
} from '../constants/billing';

export interface BankAccountDto {
  id: string;
  bankName: string;
  accountNumber: string;
  accountHolderName: string;
  isActive: boolean;
  sortOrder: number;
}

export interface InvoiceProofDto {
  id: string;
  originalName: string;
  mimeType: string;
  sizeBytes: number;
  createdAt: string;
}

export interface InvoicePaymentDto {
  id: string;
  amount: number;
  method: SubscriptionPaymentMethod;
  reference: string | null;
  note: string | null;
  paidAt: string;
  verifiedByName: string | null;
  createdAt: string;
}

export interface InvoiceSummary {
  id: string;
  invoiceNo: string;
  planName: string;
  periodStart: string;
  periodEnd: string;
  periodDays: number;
  dueAt: string;
  baseAmount: number;
  uniqueCode: number;
  totalAmount: number;
  status: InvoiceStatus;
  paymentMethod: SubscriptionPaymentMethod;
  rejectionReason: string | null;
  verifiedAt: string | null;
  createdAt: string;
  proofCount: number;
}

export interface InvoiceDetail extends InvoiceSummary {
  tenantId: string;
  tenantName: string;
  tenantSlug: string;
  subscriptionExtendedAt: string | null;
  proofs: InvoiceProofDto[];
  payments: InvoicePaymentDto[];
}

export interface BillingOverview {
  status: 'TRIAL' | 'ACTIVE' | 'OVERDUE' | 'SUSPENDED' | 'TERMINATED';
  planName: string;
  subscriptionEndsAt: string | null;
  graceEndsAt: string | null;
  openInvoiceCount: number;
  openInvoiceTotal: number;
  oldestUnpaidInvoiceId: string | null;
  bankAccounts: BankAccountDto[];
  /** Tagihan langganan per bulan untuk semua usaha milik pemilik (selain pemilik: usaha ini saja); Rp0 selama trial. */
  subscriptionBill: {
    total: number;
    businesses: Array<{
      slug: string;
      name: string;
      current: boolean;
      planName: string;
      trialEndsAt: string | null;
      amount: number;
    }>;
  };
}

export interface TenantNotificationDto {
  id: string;
  type: NotificationType;
  title: string;
  message: string;
  readAt: string | null;
  createdAt: string;
}

export interface AdminInvoiceListItem extends InvoiceSummary {
  tenantId: string;
  tenantName: string;
  tenantSlug: string;
}

export interface AdminInvoiceDetail extends InvoiceDetail {
  reviewedByName: string | null;
  reviewedAt: string | null;
}
