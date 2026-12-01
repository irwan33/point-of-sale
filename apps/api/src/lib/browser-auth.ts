import type { FastifyReply, FastifyRequest } from 'fastify';
import { jwtVerify, SignJWT } from 'jose';

import { readCookie } from './session-cookies';

export const REGISTRATION_DRAFT_COOKIE = 'registration_draft';
export const TENANT_PICKER_COOKIE = 'tenant_picker';
export const TENANT_PICKER_TTL_SECONDS = 600;
export const REGISTRATION_DRAFT_COOKIE_SECONDS = 24 * 60 * 60;

/** Navigasi browser mengirim Accept text/html; klien API dan tes tetap menerima JSON. */
/**
 * Endpoint pusat yang mengubah data hanya menerima Origin domain pusat. Origin tidak ada (klien non-browser,
 * navigasi GET) diterima; Origin lain termasuk `null` (iframe sandbox, data:, redirect lintas situs) ditolak.
 */
export function hasForeignOrigin(request: FastifyRequest, authCentralUrl: string): boolean {
  const origin = request.headers.origin;
  return origin !== undefined && origin !== new URL(authCentralUrl).origin;
}

export function wantsHtml(request: FastifyRequest): boolean {
  return /\btext\/html\b/i.test(request.headers.accept ?? '');
}

/** Kode alasan yang aman untuk URL: tidak pernah memuat token, kode, atau sub. */
export const BROWSER_REASONS = [
  'akun_belum_terdaftar',
  'email_belum_terverifikasi',
  'login_dibatalkan',
  'sesi_kedaluwarsa',
  'tautan_tidak_valid',
  'terlalu_banyak_percobaan',
  'login_gagal',
] as const;
export type BrowserReason = (typeof BROWSER_REASONS)[number];

export function browserReason(reason: string): BrowserReason {
  if (reason === 'LOGIN_CANCELLED') return 'login_dibatalkan';
  if (reason === 'EMAIL_VERIFIED_INVALID') return 'email_belum_terverifikasi';
  if (reason === 'RATE_LIMITED') return 'terlalu_banyak_percobaan';
  if (reason.startsWith('STATE_') || reason.startsWith('BROWSER_') || reason === 'PICKER_SESSION_INVALID') {
    return 'sesi_kedaluwarsa';
  }
  if (
    reason.startsWith('INVITATION_') ||
    reason.endsWith('_ALREADY_LINKED') ||
    reason === 'CODE_INVALID' ||
    reason.endsWith('_BINDING_INVALID')
  ) {
    return 'tautan_tidak_valid';
  }
  if (
    reason === 'IDENTITY_UNLINKED' ||
    reason === 'ROLE_OR_TENANT_DENIED' ||
    reason === 'TENANT_SELECTION_INVALID'
  ) {
    return 'akun_belum_terdaftar';
  }
  return 'login_gagal';
}

export function redirectToAuthError(reply: FastifyReply, reason: string) {
  reply.header('cache-control', 'no-store');
  reply.header('referrer-policy', 'no-referrer');
  return reply.redirect(`/auth/error?alasan=${browserReason(reason)}`, 302);
}

export function serializeCentralCookie(name: string, value: string, maxAgeSeconds: number, secure: boolean): string {
  return `${name}=${value}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${maxAgeSeconds}${secure ? '; Secure' : ''}`;
}

export async function signTenantPicker(identityId: string, secret: string): Promise<string> {
  return new SignJWT({ purpose: 'tenant_picker', identityId })
    .setProtectedHeader({ alg: 'HS256' })
    .setExpirationTime(`${TENANT_PICKER_TTL_SECONDS}s`)
    .sign(new TextEncoder().encode(secret));
}

export async function readTenantPicker(request: FastifyRequest, secret: string): Promise<string | null> {
  const cookie = readCookie(request.headers.cookie, TENANT_PICKER_COOKIE);
  if (!cookie) return null;
  try {
    const { payload } = await jwtVerify(cookie, new TextEncoder().encode(secret), { algorithms: ['HS256'] });
    if (payload.purpose !== 'tenant_picker' || typeof payload.identityId !== 'string') return null;
    return payload.identityId;
  } catch {
    return null;
  }
}
