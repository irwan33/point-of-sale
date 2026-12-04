import type { ApiErrorCode, PlanLimitDetails } from '@pos/shared';

export class AppError extends Error {
  readonly code: ApiErrorCode;
  readonly statusCode: number;
  readonly details?: unknown;

  constructor(code: ApiErrorCode, message: string, statusCode: number, details?: unknown) {
    super(message);
    this.name = 'AppError';
    this.code = code;
    this.statusCode = statusCode;
    this.details = details;
  }
}

export function validationError(message: string, details?: unknown): AppError {
  return new AppError('VALIDATION_ERROR', message, 400, details);
}

export function badRequest(message: string, details?: unknown): AppError {
  return new AppError('VALIDATION_ERROR', message, 400, details);
}

export function unauthorized(message = 'Sesi tidak valid atau kedaluwarsa'): AppError {
  return new AppError('UNAUTHORIZED', message, 401);
}

export function forbidden(message = 'Anda tidak memiliki akses untuk aksi ini'): AppError {
  return new AppError('FORBIDDEN', message, 403);
}

export function notFound(message = 'Data tidak ditemukan'): AppError {
  return new AppError('NOT_FOUND', message, 404);
}

export function conflict(message: string, details?: unknown): AppError {
  return new AppError('CONFLICT', message, 409, details);
}

export function insufficientStock(items: string[], details?: unknown): AppError {
  return new AppError(
    'INSUFFICIENT_STOCK',
    items.length > 0
      ? `${items.join(', ')} tidak lagi tersedia dalam jumlah tersebut.`
      : 'Stok tidak mencukupi.',
    409,
    details,
  );
}

export function invalidOrderState(message: string): AppError {
  return new AppError('INVALID_ORDER_STATE', message, 409);
}

export function tableUnavailable(message = 'Meja tidak tersedia'): AppError {
  return new AppError('TABLE_UNAVAILABLE', message, 409);
}

export function channelDisabled(message = 'Kanal pemesanan sedang tidak aktif'): AppError {
  return new AppError('CHANNEL_DISABLED', message, 403);
}

export function storeClosed(message: string, details?: unknown): AppError {
  return new AppError('STORE_CLOSED', message, 403, details);
}

export function reservationExpired(message = 'Reservasi sudah kedaluwarsa'): AppError {
  return new AppError('RESERVATION_EXPIRED', message, 409);
}

export function rateLimited(message = 'Terlalu banyak permintaan. Coba lagi nanti.'): AppError {
  return new AppError('RATE_LIMITED', message, 429);
}

export function internalError(message = 'Terjadi kesalahan pada server'): AppError {
  return new AppError('INTERNAL_ERROR', message, 500);
}

export function planLimit(details: PlanLimitDetails): AppError {
  const violation = details.violations[0];
  const resourceLabel =
    details.resource === 'outlets' ? 'outlet' : details.resource === 'staff' ? 'staf' : 'produk';
  const limitLabel = violation?.limit ?? details.limit;
  const message =
    limitLabel === null
      ? `Paket ${details.targetPlan?.name ?? 'tujuan'} tidak membatasi ${resourceLabel}.`
      : `Paket ${details.targetPlan?.name ?? 'tujuan'} maksimal ${limitLabel} ${resourceLabel} aktif.`;

  return new AppError('batas_paket_tercapai', message, 402, details);
}

export function featureNotInPlan(
  feature: string,
  targetPlan?: { code: string; name: string },
): AppError {
  return new AppError(
    'fitur_tidak_tersedia',
    `Fitur ${feature} tidak tersedia pada paket ${targetPlan?.name ?? 'saat ini'}.`,
    402,
    {
      feature,
      ...(targetPlan ? { targetPlan } : {}),
    },
  );
}

export function subscriptionSuspended(details: unknown): AppError {
  return new AppError(
    'SUBSCRIPTION_SUSPENDED',
    'Langganan ditangguhkan. Data hanya dapat dibaca dan pembayaran tetap dapat dilakukan.',
    403,
    details,
  );
}

export function subscriptionTerminated(details: unknown): AppError {
  return new AppError(
    'SUBSCRIPTION_TERMINATED',
    'Langganan telah berhenti. Akses tenant ditutup.',
    403,
    details,
  );
}

export function subscriptionRequired(): AppError {
  return new AppError('subscription_required', 'Tenant belum memiliki langganan. Hubungi admin.', 402);
}
