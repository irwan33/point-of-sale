import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

import { describe, expect, it } from 'vitest';

import { assertTemporaryCallbackAllowed } from '../src/modules/auth/google-callback';
import { assertNoFakeProviders, getEnv, resetEnvCache } from '../src/env';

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

  it('menolak start aplikasi produksi dengan CAPTCHA palsu atau secret kosong', () => {
    const saved = { ...process.env };
    const boot = (captcha: Record<string, string>) => {
      process.env = { ...saved, NODE_ENV: 'production', ...captcha };
      resetEnvCache();
      return () => getEnv();
    };
    try {
      expect(boot({ FAKE_CAPTCHA: 'true', CAPTCHA_SECRET: 'secret-turnstile' })).toThrow(/CAPTCHA palsu/);
      expect(boot({ FAKE_CAPTCHA: 'false', CAPTCHA_SECRET: '' })).toThrow(/CAPTCHA_SECRET/);
      expect(boot({ FAKE_CAPTCHA: 'false', CAPTCHA_SECRET: '   ' })).toThrow(/CAPTCHA_SECRET/);
      const unsetFake: NodeJS.ProcessEnv = { ...saved, NODE_ENV: 'production', CAPTCHA_SECRET: 'secret-turnstile' };
      delete unsetFake.FAKE_CAPTCHA;
      process.env = unsetFake;
      resetEnvCache();
      expect(() => getEnv()).toThrow(/CAPTCHA palsu/);
      expect(boot({ FAKE_CAPTCHA: 'false', CAPTCHA_SECRET: 'secret-turnstile' })).not.toThrow();
    } finally {
      process.env = saved;
      resetEnvCache();
    }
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
