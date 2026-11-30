import { assertCaptchaConfiguration } from '../env';

export interface CaptchaVerifier {
  verify(token: string, remoteIp?: string): Promise<boolean>;
}

type CaptchaEnvironment = {
  NODE_ENV: string;
  FAKE_CAPTCHA: boolean;
  CAPTCHA_SECRET: string;
};

class FakeCaptchaVerifier implements CaptchaVerifier {
  async verify(token: string): Promise<boolean> {
    if (token === 'captcha-provider-error') throw new Error('CAPTCHA_PROVIDER_ERROR');
    return token === 'captcha-test';
  }
}

export function createCaptchaVerifier(env: CaptchaEnvironment): CaptchaVerifier {
  assertCaptchaConfiguration(env);
  if (env.FAKE_CAPTCHA && env.NODE_ENV !== 'production') return new FakeCaptchaVerifier();
  throw new Error('Penyedia Cloudflare Turnstile belum dipasang; persetujuan pemilik diperlukan.');
}
