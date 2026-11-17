import { describe, expect, it } from 'vitest';

import {
  clearSessionCookie,
  durationToSeconds,
  readCookie,
  serializeSessionCookie,
} from '../src/lib/session-cookies';

describe('session cookies', () => {
  it('serializes host-only HttpOnly SameSite=Lax cookies without Domain', () => {
    const cookie = serializeSessionCookie({
      name: 'tenant_session',
      value: 'token value',
      maxAgeSeconds: 3600,
      secure: false,
    });

    expect(cookie).toBe(
      'tenant_session=token%20value; Path=/; HttpOnly; SameSite=Lax; Max-Age=3600',
    );
    expect(cookie).not.toContain('Domain=');
    expect(cookie).not.toContain('Secure');
  });

  it('adds Secure only when requested', () => {
    const cookie = serializeSessionCookie({
      name: 'admin_session',
      value: 'abc',
      maxAgeSeconds: 900,
      secure: true,
    });

    expect(cookie).toContain('; Secure');
  });

  it('clears cookies with Max-Age=0', () => {
    expect(clearSessionCookie('admin_refresh', false)).toContain('Max-Age=0');
  });

  it('reads a cookie from the Cookie header', () => {
    const header = 'a=1; tenant_session=hello%20world; admin_session=xyz';
    expect(readCookie(header, 'tenant_session')).toBe('hello world');
    expect(readCookie(header, 'missing')).toBeNull();
    expect(readCookie(undefined, 'tenant_session')).toBeNull();
  });

  it('parses JWT durations', () => {
    expect(durationToSeconds('12h', 0)).toBe(43_200);
    expect(durationToSeconds('15m', 0)).toBe(900);
    expect(durationToSeconds('30d', 0)).toBe(2_592_000);
    expect(durationToSeconds('invalid', 42)).toBe(42);
  });
});
