import type { FastifyRequest } from 'fastify';

import { getEnv } from '../env';

export const SESSION_COOKIE_NAMES = {
  adminSession: 'admin_session',
  adminRefresh: 'admin_refresh',
  tenantSession: 'tenant_session',
  tenantRefresh: 'tenant_refresh',
} as const;

export function durationToSeconds(value: string, fallbackSeconds: number): number {
  const match = /^(\d+)([smhd])$/.exec(value.trim());
  if (!match) {
    return fallbackSeconds;
  }

  const amount = Number(match[1]);
  const unit = match[2];

  switch (unit) {
    case 's':
      return amount;
    case 'm':
      return amount * 60;
    case 'h':
      return amount * 3_600;
    case 'd':
      return amount * 86_400;
    default:
      return fallbackSeconds;
  }
}

export function serializeSessionCookie(input: {
  name: string;
  value: string;
  maxAgeSeconds: number;
  secure: boolean;
}): string {
  const parts = [
    `${input.name}=${encodeURIComponent(input.value)}`,
    'Path=/',
    'HttpOnly',
    'SameSite=Lax',
    `Max-Age=${Math.max(0, Math.floor(input.maxAgeSeconds))}`,
  ];

  if (input.secure) {
    parts.push('Secure');
  }

  return parts.join('; ');
}

export function clearSessionCookie(name: string, secure: boolean): string {
  return serializeSessionCookie({ name, value: '', maxAgeSeconds: 0, secure });
}

export function readCookie(
  header: string | string[] | undefined,
  name: string,
): string | null {
  const raw = Array.isArray(header) ? header.join(';') : header;
  if (!raw) {
    return null;
  }

  for (const part of raw.split(';')) {
    const [key, ...rest] = part.trim().split('=');
    if (key === name) {
      const value = rest.join('=');
      try {
        return decodeURIComponent(value);
      } catch {
        return value;
      }
    }
  }

  return null;
}

export function readSessionToken(request: FastifyRequest, cookieName: string): string | null {
  return readCookie(request.headers.cookie, cookieName);
}

export function cookiesAreSecure(): boolean {
  const env = getEnv();
  if (env.COOKIE_SECURE !== undefined) {
    return env.COOKIE_SECURE;
  }

  return env.NODE_ENV === 'production' && env.PUBLIC_APP_URL.startsWith('https://');
}

export function sessionCookieHeaders(input: {
  sessionName: string;
  sessionToken: string;
  sessionSeconds: number;
  refreshName: string;
  refreshToken: string;
  refreshSeconds: number;
}): string[] {
  const secure = cookiesAreSecure();

  return [
    serializeSessionCookie({
      name: input.sessionName,
      value: input.sessionToken,
      maxAgeSeconds: input.sessionSeconds,
      secure,
    }),
    serializeSessionCookie({
      name: input.refreshName,
      value: input.refreshToken,
      maxAgeSeconds: input.refreshSeconds,
      secure,
    }),
  ];
}

export function clearedSessionCookieHeaders(
  sessionName: string,
  refreshName: string,
): string[] {
  const secure = cookiesAreSecure();
  return [clearSessionCookie(sessionName, secure), clearSessionCookie(refreshName, secure)];
}
