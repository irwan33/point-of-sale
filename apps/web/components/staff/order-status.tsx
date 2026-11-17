import type { OrderStatus, PaymentStatus } from '@pos/shared';
import { Badge } from '@pos/ui';

import { orderStatusTone, paymentStatusTone } from '@/lib/format';

export function OrderStatusBadges({
  status,
  statusLabel,
  paymentStatus,
  paymentStatusLabel,
}: {
  status: OrderStatus;
  statusLabel: string;
  paymentStatus: PaymentStatus;
  paymentStatusLabel: string;
}) {
  return (
    <span className="inline-flex flex-wrap items-center gap-1.5">
      <Badge tone={orderStatusTone(status)}>{statusLabel}</Badge>
      <Badge tone={paymentStatusTone(paymentStatus)}>{paymentStatusLabel}</Badge>
    </span>
  );
}
