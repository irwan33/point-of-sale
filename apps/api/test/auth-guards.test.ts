import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

import { describe, expect, it } from 'vitest';

import { assertTemporaryCallbackAllowed } from '../src/modules/auth/google-callback';
import { assertNoFakeProviders } from '../src/env';

const root = fileURLToPath(new URL('../', import.meta.url));

describe('guard autentikasi produksi', () => {
  it('menolak penyedia OIDC atau pengirim email palsu di produksi', () => {
    expect(() =>
      assertNoFakeProviders({ NODE_ENV: 'production', FAKE_OIDC_PROVIDER: true, FAKE_EMAIL_SENDER: false }),
    ).toThrow();
    expect(() =>
      assertNoFakeProviders({ NODE_ENV: 'production', FAKE_OIDC_PROVIDER: false, FAKE_EMAIL_SENDER: true }),
    ).toThrow();
    expect(() =>
      assertNoFakeProviders({ NODE_ENV: 'production', FAKE_OIDC_PROVIDER: false, FAKE_EMAIL_SENDER: false }),
    ).not.toThrow();
  });

  it('menolak callback sementara di produksi', () => {
    expect(() => assertTemporaryCallbackAllowed('production')).toThrow();
    expect(() => assertTemporaryCallbackAllowed('test')).not.toThrow();
  });

  it('modul OAuth tidak menulis log berisi kode, token, atau sub', () => {
    for (const file of ['src/modules/auth/google.ts', 'src/modules/auth/google-callback.ts']) {
      const source = readFileSync(`${root}${file}`, 'utf8');
      expect(source).not.toMatch(/console\.(log|error|info|debug)/);
    }
  });
});
