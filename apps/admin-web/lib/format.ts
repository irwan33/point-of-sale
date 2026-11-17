import type { AdminRole, InvoiceStatus, TenantStatus } from '@pos/shared';
import type { BadgeTone } from '@pos/ui';

export function formatDate(value: string | null): string {
  if (!value) {
    return '-';
  }

  return new Intl.DateTimeFormat('id-ID', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  }).format(new Date(value));
}

export function formatDateTime(value: string): string {
  return new Intl.DateTimeFormat('id-ID', {
    day: '2-digit',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
  }).format(new Date(value));
}

export function tenantStatusTone(status: TenantStatus): BadgeTone {
  switch (status) {
    case 'ACTIVE':
      return 'ok';
    case 'TRIAL':
      return 'dark';
    case 'OVERDUE':
      return 'low';
    case 'SUSPENDED':
    case 'TERMINATED':
      return 'out';
  }
}

export function invoiceStatusTone(status: InvoiceStatus): BadgeTone {
  switch (status) {
    case 'PAID':
      return 'ok';
    case 'PENDING_VERIFICATION':
      return 'low';
    case 'OVERDUE':
      return 'out';
    case 'CANCELLED':
      return 'muted';
    case 'UNPAID':
      return 'default';
  }
}

export function adminRoleTone(role: AdminRole): BadgeTone {
  switch (role) {
    case 'ADMIN':
      return 'dark';
    case 'FINANCE':
      return 'ok';
    case 'SUPPORT':
      return 'low';
  }
}
