import { describe, expect, it } from 'vitest';

import { createCaptchaVerifier, TurnstileVerifier } from '../src/lib/captcha';
import { assertNoFakeProviders, getEnv, resetEnvCache } from '../src/env';

describe('guard autentikasi produksi', () => {
  it('menolak pengirim email palsu di produksi', () => {
    expect(() => assertNoFakeProviders({ NODE_ENV: 'production', FAKE_EMAIL_SENDER: true })).toThrow();
    expect(() => assertNoFakeProviders({ NODE_ENV: 'production', FAKE_EMAIL_SENDER: false })).not.toThrow();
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

describe('validasi start produksi', () => {
  const production = {
    NODE_ENV: 'production',
    AUTH_CENTRAL_URL: 'https://auth.loka.example',
    BASE_DOMAIN: 'loka.example',
    FAKE_CAPTCHA: 'false',
    CAPTCHA_SECRET: 'secret-turnstile',
    FAKE_EMAIL_SENDER: 'false',
  };
  const saved = { ...process.env };
  const boot = (overrides: Record<string, string | undefined>) => {
    const next: NodeJS.ProcessEnv = { ...saved, ...production };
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

  it('menolak start produksi dengan CAPTCHA palsu', () => {
    expect(() => boot({ FAKE_CAPTCHA: 'true' })).toThrow(/CAPTCHA palsu/);
  });

  it('menolak start produksi tanpa CAPTCHA_SECRET', () => {
    expect(() => boot({ CAPTCHA_SECRET: '' })).toThrow(/CAPTCHA_SECRET/);
  });

  it('start produksi dengan konfigurasi lengkap memakai verifier Turnstile', () => {
    const env = boot({});
    expect(createCaptchaVerifier(env)).toBeInstanceOf(TurnstileVerifier);
  });

  it('menolak start produksi dengan CAPTCHA_ACTION kosong', () => {
    expect(() => boot({ CAPTCHA_ACTION: '' })).toThrow(/CAPTCHA_ACTION/);
  });

  it('menolak start produksi dengan pengirim email palsu', () => {
    expect(() => boot({ FAKE_EMAIL_SENDER: 'true' })).toThrow(/Penyedia palsu/);
  });

  it('SELF_SIGNUP_ENABLED default false', () => {
    expect(boot({ SELF_SIGNUP_ENABLED: undefined }).SELF_SIGNUP_ENABLED).toBe(false);
  });
});
