import type {
  AdminInvoiceDetail,
  AdminInvoiceListItem,
  InvoiceDetail,
  InvoicePaymentDto,
  InvoiceProofDto,
  InvoiceSummary,
} from '@pos/shared';

interface InvoiceLike {
  id: string;
  invoiceNo: string;
  planName: string;
  periodStart: Date;
  periodEnd: Date;
  periodDays: number;
  dueAt: Date;
  baseAmount: unknown;
  uniqueCode: number;
  totalAmount: unknown;
  status: InvoiceSummary['status'];
  paymentMethod: InvoiceSummary['paymentMethod'];
  rejectionReason: string | null;
  verifiedAt: Date | null;
  createdAt: Date;
  tenantId: string;
  subscriptionExtendedAt: Date | null;
}

interface ProofLike {
  id: string;
  originalName: string;
  mimeType: string;
  sizeBytes: number;
  createdAt: Date;
}

interface PaymentLike {
  id: string;
  amount: unknown;
  method: InvoicePaymentDto['method'];
  reference: string | null;
  note: string | null;
  paidAt: Date;
  createdAt: Date;
  verifiedBy?: { name: string } | null;
}

interface DetailLike extends InvoiceLike {
  tenant: { id: string; name: string; slug: string };
  proofs: ProofLike[];
  payments: PaymentLike[];
  reviewedBy?: { name: string } | null;
  reviewedAt?: Date | null;
}

export function toProofDto(proof: ProofLike): InvoiceProofDto {
  return {
    id: proof.id,
    originalName: proof.originalName,
    mimeType: proof.mimeType,
    sizeBytes: proof.sizeBytes,
    createdAt: proof.createdAt.toISOString(),
  };
}

export function toPaymentDto(payment: PaymentLike): InvoicePaymentDto {
  return {
    id: payment.id,
    amount: Number(payment.amount),
    method: payment.method,
    reference: payment.reference,
    note: payment.note,
    paidAt: payment.paidAt.toISOString(),
    verifiedByName: payment.verifiedBy?.name ?? null,
    createdAt: payment.createdAt.toISOString(),
  };
}

export function toInvoiceSummary(invoice: InvoiceLike, proofCount: number): InvoiceSummary {
  return {
    id: invoice.id,
    invoiceNo: invoice.invoiceNo,
    planName: invoice.planName,
    periodStart: invoice.periodStart.toISOString(),
    periodEnd: invoice.periodEnd.toISOString(),
    periodDays: invoice.periodDays,
    dueAt: invoice.dueAt.toISOString(),
    baseAmount: Number(invoice.baseAmount),
    uniqueCode: invoice.uniqueCode,
    totalAmount: Number(invoice.totalAmount),
    status: invoice.status,
    paymentMethod: invoice.paymentMethod,
    rejectionReason: invoice.rejectionReason,
    verifiedAt: invoice.verifiedAt?.toISOString() ?? null,
    createdAt: invoice.createdAt.toISOString(),
    proofCount,
  };
}

export function toInvoiceDetail(invoice: DetailLike): InvoiceDetail {
  return {
    ...toInvoiceSummary(invoice, invoice.proofs.length),
    tenantId: invoice.tenant.id,
    tenantName: invoice.tenant.name,
    tenantSlug: invoice.tenant.slug,
    subscriptionExtendedAt: invoice.subscriptionExtendedAt?.toISOString() ?? null,
    proofs: invoice.proofs.map(toProofDto),
    payments: invoice.payments.map(toPaymentDto),
  };
}

export function toAdminInvoiceListItem(
  invoice: InvoiceLike & { tenant: { id: string; name: string; slug: string } },
  proofCount: number,
): AdminInvoiceListItem {
  return {
    ...toInvoiceSummary(invoice, proofCount),
    tenantId: invoice.tenant.id,
    tenantName: invoice.tenant.name,
    tenantSlug: invoice.tenant.slug,
  };
}

export function toAdminInvoiceDetail(invoice: DetailLike): AdminInvoiceDetail {
  return {
    ...toInvoiceDetail(invoice),
    reviewedByName: invoice.reviewedBy?.name ?? null,
    reviewedAt: invoice.reviewedAt?.toISOString() ?? null,
  };
}
