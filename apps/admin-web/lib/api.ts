import type { AdminSession, AdminUser } from './types';

export const API_BASE = process.env.NEXT_PUBLIC_API_URL ?? '/api/v1';

const ACCESS_KEY = 'pos.admin.access';
const REFRESH_KEY = 'pos.admin.refresh';

interface ApiEnvelope<T> {
  success: boolean;
  data: T;
  error?: {
    code: string;
    message: string;
    details?: unknown;
  };
}

export class AdminApiError extends Error {
  readonly code: string;
  readonly status: number;
  readonly details?: unknown;

  constructor(code: string, message: string, status: number, details?: unknown) {
    super(message);
    this.name = 'AdminApiError';
    this.code = code;
    this.status = status;
    this.details = details;
  }
}

export function getAdminAccessToken(): string | null {
  if (typeof window === 'undefined') {
    return null;
  }
  return window.sessionStorage.getItem(ACCESS_KEY);
}

export function getAdminRefreshToken(): string | null {
  if (typeof window === 'undefined') {
    return null;
  }
  return window.sessionStorage.getItem(REFRESH_KEY);
}

export function setAdminTokens(accessToken: string, refreshToken: string): void {
  if (typeof window === 'undefined') {
    return;
  }
  window.sessionStorage.setItem(ACCESS_KEY, accessToken);
  window.sessionStorage.setItem(REFRESH_KEY, refreshToken);
}

export function clearAdminTokens(): void {
  if (typeof window === 'undefined') {
    return;
  }
  window.sessionStorage.removeItem(ACCESS_KEY);
  window.sessionStorage.removeItem(REFRESH_KEY);
}

async function refreshAdminToken(): Promise<boolean> {
  const refreshToken = getAdminRefreshToken();
  if (!refreshToken) {
    return false;
  }

  try {
    const response = await fetch(`${API_BASE}/admin/auth/refresh`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ refreshToken }),
      credentials: 'include',
      cache: 'no-store',
    });
    const envelope = (await response.json()) as ApiEnvelope<AdminSession>;

    if (!response.ok || !envelope.success) {
      clearAdminTokens();
      return false;
    }

    setAdminTokens(envelope.data.accessToken, envelope.data.refreshToken);
    return true;
  } catch {
    clearAdminTokens();
    return false;
  }
}

export interface AdminFetchOptions {
  method?: 'GET' | 'POST' | 'PATCH' | 'PUT' | 'DELETE';
  body?: unknown;
  auth?: boolean;
  retry?: boolean;
}

export async function adminFetch<T>(path: string, options: AdminFetchOptions = {}): Promise<T> {
  const headers = new Headers();
  const token = getAdminAccessToken();

  if (options.auth !== false && token) {
    headers.set('authorization', `Bearer ${token}`);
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
      cache: 'no-store',
    });
  } catch {
    throw new AdminApiError('NETWORK_ERROR', 'Tidak dapat terhubung ke API admin.', 0);
  }

  if (response.status === 401 && options.auth !== false && options.retry !== false) {
    const refreshed = await refreshAdminToken();
    if (refreshed) {
      return adminFetch<T>(path, { ...options, retry: false });
    }
  }

  let envelope: ApiEnvelope<T> | null = null;
  try {
    envelope = (await response.json()) as ApiEnvelope<T>;
  } catch {
    envelope = null;
  }

  if (!response.ok || !envelope?.success) {
    throw new AdminApiError(
      envelope?.error?.code ?? 'REQUEST_FAILED',
      envelope?.error?.message ?? `Permintaan gagal (${response.status}).`,
      response.status,
      envelope?.error?.details,
    );
  }

  return envelope.data;
}

export async function adminDownload(path: string, retry = true): Promise<Blob> {
  const token = getAdminAccessToken();
  const headers = new Headers();
  if (token) {
    headers.set('authorization', `Bearer ${token}`);
  }

  let response: Response;
  try {
    response = await fetch(`${API_BASE}${path}`, {
      headers,
      credentials: 'include',
      cache: 'no-store',
    });
  } catch {
    throw new AdminApiError('NETWORK_ERROR', 'Tidak dapat terhubung ke API admin.', 0);
  }

  if (response.status === 401 && retry) {
    const refreshed = await refreshAdminToken();
    if (refreshed) {
      return adminDownload(path, false);
    }
  }

  if (!response.ok) {
    let envelope: ApiEnvelope<unknown> | null = null;
    try {
      envelope = (await response.json()) as ApiEnvelope<unknown>;
    } catch {
      envelope = null;
    }
    throw new AdminApiError(
      envelope?.error?.code ?? 'REQUEST_FAILED',
      envelope?.error?.message ?? `Permintaan gagal (${response.status}).`,
      response.status,
      envelope?.error?.details,
    );
  }

  return response.blob();
}

export async function adminLogin(email: string, password: string): Promise<AdminSession> {
  const session = await adminFetch<AdminSession>('/admin/auth/login', {
    method: 'POST',
    body: { email, password },
    auth: false,
  });
  setAdminTokens(session.accessToken, session.refreshToken);
  return session;
}

export async function adminMe(): Promise<AdminUser> {
  return adminFetch<AdminUser>('/admin/auth/me');
}

export async function adminLogout(): Promise<void> {
  const refreshToken = getAdminRefreshToken();
  if (refreshToken) {
    await adminFetch('/admin/auth/logout', {
      method: 'POST',
      body: { refreshToken },
      auth: false,
    }).catch(() => undefined);
  }
  clearAdminTokens();
}

export function getAdminErrorMessage(error: unknown): string {
  if (error instanceof AdminApiError || error instanceof Error) {
    return error.message;
  }
  return 'Terjadi kesalahan. Coba lagi.';
}
