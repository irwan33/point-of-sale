import { resolveHost, type PaginationMeta } from '@pos/shared';

import { getStoredToken } from './token';

export const API_BASE = process.env.NEXT_PUBLIC_API_URL ?? '/api/v1';

interface ApiEnvelope<T> {
  success: boolean;
  data: T;
  meta?: PaginationMeta;
  error?: {
    code: string;
    message: string;
    details?: unknown;
  };
}

export class ApiError extends Error {
  readonly code: string;
  readonly status: number;
  readonly details?: unknown;

  constructor(code: string, message: string, status: number, details?: unknown) {
    super(message);
    this.name = 'ApiError';
    this.code = code;
    this.status = status;
    this.details = details;
  }
}

export interface ApiResult<T> {
  data: T;
  meta?: PaginationMeta;
}

function getTenantSlugFromBrowser(): string | null {
  if (typeof window === 'undefined') {
    return null;
  }

  const baseDomain = (process.env.NEXT_PUBLIC_BASE_DOMAIN ?? '').trim();
  if (!baseDomain) {
    return null;
  }

  const adminSubdomain = (process.env.NEXT_PUBLIC_ADMIN_SUBDOMAIN ?? 'admin').trim();
  const resolved = resolveHost(window.location.host, baseDomain, adminSubdomain);
  return resolved.kind === 'tenant' ? resolved.slug : null;
}

export interface ApiRequestOptions {
  method?: 'GET' | 'POST' | 'PATCH' | 'PUT' | 'DELETE';
  body?: unknown;
  token?: string | null;
  headers?: HeadersInit;
  cache?: RequestCache;
}

export async function apiFetchResult<T>(
  path: string,
  options: ApiRequestOptions = {},
): Promise<ApiResult<T>> {
  const token = options.token === undefined ? getStoredToken() : options.token;
  const headers = new Headers(options.headers);

  if (token) {
    headers.set('authorization', `Bearer ${token}`);
  }

  const tenantSlug = getTenantSlugFromBrowser();
  if (tenantSlug) {
    headers.set('x-tenant-slug', tenantSlug);
  }

  let body: string | undefined;
  if (options.body !== undefined) {
    headers.set('content-type', 'application/json');
    body = JSON.stringify(options.body);
  }

  let response: Response;
  try {
    response = await fetch(`${API_BASE}${path}`, {
      method: options.method ?? 'GET',
      headers,
      body,
      credentials: 'include',
      cache: options.cache ?? 'no-store',
    });
  } catch {
    throw new ApiError(
      'NETWORK_ERROR',
      'Tidak dapat terhubung ke server. Pastikan API sedang berjalan.',
      0,
    );
  }

  let envelope: ApiEnvelope<T> | null = null;
  try {
    envelope = (await response.json()) as ApiEnvelope<T>;
  } catch {
    envelope = null;
  }

  if (!response.ok || !envelope?.success) {
    throw new ApiError(
      envelope?.error?.code ?? 'REQUEST_FAILED',
      envelope?.error?.message ?? `Permintaan gagal (${response.status}).`,
      response.status,
      envelope?.error?.details,
    );
  }

  return {
    data: envelope.data,
    ...(envelope.meta ? { meta: envelope.meta } : {}),
  };
}

export async function apiFetch<T>(path: string, options: ApiRequestOptions = {}): Promise<T> {
  const result = await apiFetchResult<T>(path, options);
  return result.data;
}

async function billingRequest(path: string, init: RequestInit): Promise<Response> {
  const headers = new Headers(init.headers);
  const token = getStoredToken();
  if (token) {
    headers.set('authorization', `Bearer ${token}`);
  }

  const tenantSlug = getTenantSlugFromBrowser();
  if (tenantSlug) {
    headers.set('x-tenant-slug', tenantSlug);
  }

  let response: Response;
  try {
    response = await fetch(`${API_BASE}${path}`, {
      ...init,
      headers,
      credentials: 'include',
      cache: 'no-store',
    });
  } catch {
    throw new ApiError(
      'NETWORK_ERROR',
      'Tidak dapat terhubung ke server. Pastikan API sedang berjalan.',
      0,
    );
  }

  if (!response.ok) {
    let envelope: ApiEnvelope<unknown> | null = null;
    try {
      envelope = (await response.json()) as ApiEnvelope<unknown>;
    } catch {
      envelope = null;
    }

    throw new ApiError(
      envelope?.error?.code ?? 'REQUEST_FAILED',
      envelope?.error?.message ?? `Permintaan gagal (${response.status}).`,
      response.status,
      envelope?.error?.details,
    );
  }

  return response;
}

export async function apiUploadFile<T>(path: string, file: File): Promise<T> {
  const response = await billingRequest(path, {
    method: 'POST',
    headers: {
      'content-type': file.type,
      'x-file-name': encodeURIComponent(file.name),
    },
    body: file,
  });

  const envelope = (await response.json()) as ApiEnvelope<T>;
  return envelope.data;
}

export async function apiDownloadFile(path: string): Promise<Blob> {
  const response = await billingRequest(path, { method: 'GET' });
  return response.blob();
}

export function buildQuery(
  params: Record<string, string | number | boolean | undefined | null>,
): string {
  const search = new URLSearchParams();

  for (const [key, value] of Object.entries(params)) {
    if (value === undefined || value === null || value === '') {
      continue;
    }
    search.set(key, String(value));
  }

  const query = search.toString();
  return query ? `?${query}` : '';
}

export function getApiErrorMessage(error: unknown): string {
  if (error instanceof ApiError) {
    return error.message;
  }

  if (error instanceof Error) {
    return error.message;
  }

  return 'Terjadi kesalahan. Coba lagi.';
}
