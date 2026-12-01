import { createHash } from 'node:crypto';

import { assertCaptchaConfiguration } from '../env';

import { prismaAdmin } from './prisma';

export interface CaptchaVerifier {
  verify(token: string, remoteIp?: string): Promise<boolean>;
}

type CaptchaEnvironment = {
  NODE_ENV: string;
  FAKE_CAPTCHA: boolean;
  CAPTCHA_SECRET: string;
  CAPTCHA_SITEVERIFY_URL: string;
  CAPTCHA_HOSTNAME: string;
  CAPTCHA_ACTION: string;
  CAPTCHA_TIMEOUT_MS: number;
  AUTH_CENTRAL_URL: string;
};

/** Token Turnstile berlaku 300 detik; penanda sekali pakai disimpan selama itu. */
const TOKEN_TTL_MS = 300_000;

class FakeCaptchaVerifier implements CaptchaVerifier {
  async verify(token: string): Promise<boolean> {
    if (token === 'captcha-provider-error') throw new Error('CAPTCHA_PROVIDER_ERROR');
    return token === 'captcha-test';
  }
}

/** Cloudflare Turnstile siteverify. Gagal-tertutup: galat apa pun berarti token ditolak. */
export class TurnstileVerifier implements CaptchaVerifier {
  constructor(
    private readonly config: {
      secret: string;
      url: string;
      hostname: string;
      action: string;
      timeoutMs: number;
    },
  ) {}

  async verify(token: string, remoteIp?: string): Promise<boolean> {
    try {
      const body = new URLSearchParams({ secret: this.config.secret, response: token });
      if (remoteIp) body.set('remoteip', remoteIp);
      const response = await fetch(this.config.url, {
        method: 'POST',
        body,
        signal: AbortSignal.timeout(this.config.timeoutMs),
      });
      if (!response.ok) return false;
      const result = (await response.json()) as { success?: unknown; hostname?: unknown; action?: unknown };
      if (result?.success !== true || result.hostname !== this.config.hostname) return false;
      if (this.config.action && result.action !== this.config.action) return false;
      return await claimToken(token);
    } catch {
      return false;
    }
  }
}

/** Siteverify Cloudflare hanya "eventually consistent" untuk token ganda; tabel ini menjamin sekali pakai. */
async function claimToken(token: string): Promise<boolean> {
  const tokenHash = createHash('sha256').update(token).digest('hex');
  const { count } = await prismaAdmin.captchaRedemption.createMany({
    data: [{ tokenHash, expiresAt: new Date(Date.now() + TOKEN_TTL_MS) }],
    skipDuplicates: true,
  });
  return count === 1;
}

export function createCaptchaVerifier(env: CaptchaEnvironment): CaptchaVerifier {
  assertCaptchaConfiguration(env);
  if (env.FAKE_CAPTCHA && env.NODE_ENV !== 'production') return new FakeCaptchaVerifier();
  if (!env.CAPTCHA_SECRET.trim()) throw new Error('CAPTCHA_SECRET wajib diisi untuk Cloudflare Turnstile.');
  return new TurnstileVerifier({
    secret: env.CAPTCHA_SECRET,
    url: env.CAPTCHA_SITEVERIFY_URL,
    hostname: env.CAPTCHA_HOSTNAME || new URL(env.AUTH_CENTRAL_URL).hostname,
    action: env.CAPTCHA_ACTION,
    timeoutMs: env.CAPTCHA_TIMEOUT_MS,
  });
}
