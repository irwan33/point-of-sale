import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

import { describe, expect, it } from 'vitest';

import { createCaptchaVerifier, TurnstileVerifier } from '../src/lib/captcha';
import { assertNoFakeProviders, getEnv, isGoogleLoginEnabled, resetEnvCache } from '../src/env';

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
});

describe('validasi start produksi untuk login Google', () => {
  const google = {
    NODE_ENV: 'production',
    GOOGLE_LOGIN_ENABLED: 'true',
    GOOGLE_CLIENT_ID: 'prod-client',
    GOOGLE_CLIENT_SECRET: 'prod-secret',
    GOOGLE_REDIRECT_URI: 'https://auth.loka.example/api/v1/auth/google/callback',
    AUTH_CENTRAL_URL: 'https://auth.loka.example',
    BASE_DOMAIN: 'loka.example',
    FAKE_CAPTCHA: 'false',
    CAPTCHA_SECRET: 'secret-turnstile',
    FAKE_OIDC_PROVIDER: 'false',
    FAKE_EMAIL_SENDER: 'false',
  };
  const saved = { ...process.env };
  const boot = (overrides: Record<string, string | undefined>) => {
    const next: NodeJS.ProcessEnv = { ...saved, ...google };
    for (const [key, value] of Object.entries(overrides)) {
      if (value === undefined) delete next[key];
      else next[key] = value;
    }
    process.env = next;
    resetEnvCache();
    try {
      return getEnv();
    } finally {
      process.env = saved;
      resetEnvCache();
    }
  };

  it('start produksi dengan login Google mati tetap jalan dan Google tidak aktif', () => {
    const env = boot({ GOOGLE_LOGIN_ENABLED: undefined, GOOGLE_CLIENT_ID: '', GOOGLE_CLIENT_SECRET: '' });
    expect(env.GOOGLE_LOGIN_ENABLED).toBe(false);
    expect(isGoogleLoginEnabled(env)).toBe(false);
  });

  it.each(['GOOGLE_CLIENT_ID', 'GOOGLE_CLIENT_SECRET', 'GOOGLE_REDIRECT_URI', 'AUTH_CENTRAL_URL', 'BASE_DOMAIN'])(
    'menolak start produksi dengan Google aktif tanpa %s',
    (name) => {
      expect(() => boot({ [name]: undefined })).toThrow(new RegExp(`variabel kosong: ${name}\\.`));
    },
  );

  it('menolak start produksi dengan Google aktif dan CAPTCHA palsu', () => {
    expect(() => boot({ FAKE_CAPTCHA: 'true' })).toThrow(/CAPTCHA palsu/);
  });

  it('menolak start produksi dengan Google aktif tanpa CAPTCHA_SECRET', () => {
    expect(() => boot({ CAPTCHA_SECRET: '' })).toThrow(/CAPTCHA_SECRET/);
  });

  it('start produksi dengan Google aktif dan konfigurasi lengkap memakai verifier Turnstile', () => {
    const env = boot({});
    expect(createCaptchaVerifier(env)).toBeInstanceOf(TurnstileVerifier);
  });

  it('menolak start produksi dengan CAPTCHA_ACTION kosong', () => {
    expect(() => boot({ CAPTCHA_ACTION: '' })).toThrow(/CAPTCHA_ACTION/);
  });

  it('menolak start produksi dengan penyedia OIDC palsu', () => {
    expect(() => boot({ FAKE_OIDC_PROVIDER: 'true' })).toThrow(/Penyedia palsu/);
  });

  it('menolak start produksi dengan pengirim email palsu', () => {
    expect(() => boot({ FAKE_EMAIL_SENDER: 'true' })).toThrow(/Penyedia palsu/);
  });

  it('SELF_SIGNUP_ENABLED default false', () => {
    expect(boot({ GOOGLE_LOGIN_ENABLED: 'false', SELF_SIGNUP_ENABLED: undefined }).SELF_SIGNUP_ENABLED).toBe(false);
  });

  it('login Google selalu aktif di dev dan tes tanpa flag', () => {
    expect(isGoogleLoginEnabled({ NODE_ENV: 'test', GOOGLE_LOGIN_ENABLED: false })).toBe(true);
    expect(isGoogleLoginEnabled({ NODE_ENV: 'development', GOOGLE_LOGIN_ENABLED: false })).toBe(true);
  });

  it('modul OAuth tidak menulis log berisi kode, token, atau sub', () => {
    for (const file of ['src/modules/auth/google.ts', 'src/modules/auth/google-callback.ts']) {
      const source = readFileSync(`${root}${file}`, 'utf8');
      expect(source).not.toMatch(/console\.(log|error|info|debug)/);
    }
  });
});
