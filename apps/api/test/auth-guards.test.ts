import { describe, expect, it } from 'vitest';

import { createCaptchaVerifier, TurnstileVerifier } from '../src/lib/captcha';
import { assertNoFakeProviders, getEnv, resetEnvCache } from '../src/env';
import { createEmailSender, SmtpEmailSender } from '../src/lib/email';

describe('guard autentikasi produksi', () => {
  it('menolak pengirim email palsu di produksi', () => {
    expect(() => assertNoFakeProviders({ NODE_ENV: 'production', FAKE_EMAIL_SENDER: true })).toThrow();
    expect(() => assertNoFakeProviders({ NODE_ENV: 'production', FAKE_EMAIL_SENDER: false })).not.toThrow();
  });

  it('menolak start aplikasi produksi dengan CAPTCHA palsu atau secret kosong', () => {
    const saved = { ...process.env };
    const boot = (captcha: Record<string, string>) => {
      process.env = {
        ...saved,
        NODE_ENV: 'production',
        SMTP_HOST: 'smtp.loka.example',
        SMTP_FROM: 'no-reply@loka.example',
        VERIFICATION_CODE_KEY: 'k'.repeat(32),
        ...captcha,
      };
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
    SMTP_HOST: 'smtp.loka.example',
    SMTP_FROM: 'UbyKasir <no-reply@loka.example>',
    VERIFICATION_CODE_KEY: 'k'.repeat(32),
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

  it.each(['SMTP_HOST', 'SMTP_FROM'])('menolak start produksi tanpa %s', (name) => {
    expect(() => boot({ [name]: '' })).toThrow(new RegExp(`SMTP produksi kosong: ${name}`));
  });

  it('menolak start produksi dengan SMTP_USER tanpa SMTP_PASS', () => {
    expect(() => boot({ SMTP_USER: 'user' })).toThrow(/SMTP_USER dan SMTP_PASS/);
  });

  it('menolak start produksi tanpa kunci HMAC kode verifikasi', () => {
    expect(() => boot({ VERIFICATION_CODE_KEY: 'pendek' })).toThrow(/VERIFICATION_CODE_KEY/);
  });

  it('produksi memakai adapter SMTP, bukan kotak keluar palsu', () => {
    expect(createEmailSender(boot({}))).toBeInstanceOf(SmtpEmailSender);
  });

  it('SELF_SIGNUP_ENABLED default false', () => {
    expect(boot({ SELF_SIGNUP_ENABLED: undefined }).SELF_SIGNUP_ENABLED).toBe(false);
  });
});
