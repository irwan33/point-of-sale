import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { buildApp } from '../src/app';
import { prismaAdmin } from '../src/lib/prisma';

type TestApp = Awaited<ReturnType<typeof buildApp>>;

async function databaseReachable(): Promise<boolean> {
  try {
    await Promise.race([
      prismaAdmin.$queryRaw`SELECT 1`,
      new Promise((_, reject) => setTimeout(() => reject(new Error('timeout')), 1_500)),
    ]);
    return true;
  } catch {
    return false;
  }
}

const dbAvailable = await databaseReachable();
const prefix = 'E2E-NEWSLETTER-';

describe.runIf(dbAvailable)('newsletter publik', () => {
  let app: TestApp;

  beforeAll(async () => {
    app = await buildApp();
    await app.ready();
  });

  afterAll(async () => {
    await prismaAdmin.newsletterSubscriber.deleteMany({
      where: { email: { startsWith: prefix.toLowerCase() } },
    });
    await app.close();
  });

  function subscribe(email: string, extra: Record<string, unknown> = {}, ip = '127.0.0.1') {
    return app.inject({
      method: 'POST',
      url: '/api/v1/public/newsletter',
      remoteAddress: ip,
      payload: { email, consent: true, website: '', source: 'landing_footer', ...extra },
    });
  }

  it('memvalidasi email dan persetujuan', async () => {
    expect((await subscribe('bukan-email')).statusCode).toBe(400);
    expect((await subscribe(`${prefix}NO-CONSENT@example.com`, { consent: false })).statusCode).toBe(400);
  });

  it('menyimpan email lowercase dan respons duplikat tidak membocorkan status', async () => {
    const email = `${prefix}${Date.now()}@Example.com`;
    const first = await subscribe(email);
    const second = await subscribe(email.toLowerCase());
    expect(first.statusCode).toBe(200);
    expect(second.statusCode).toBe(200);
    expect(first.json()).toEqual(second.json());

    const stored = await prismaAdmin.newsletterSubscriber.findUnique({
      where: { email: email.toLowerCase() },
      select: { email: true, consentAt: true, source: true },
    });
    expect(stored?.email).toBe(email.toLowerCase());
    expect(stored?.consentAt).toBeInstanceOf(Date);
    expect(stored?.source).toBe('landing_footer');
  });

  it('menolak body publik di atas 16 KB', async () => {
    const response = await app.inject({
      method: 'POST',
      url: '/api/v1/public/newsletter',
      headers: { host: 'localhost', 'content-type': 'application/json' },
      payload: JSON.stringify({ email: 'large@example.com', consent: true, website: 'a'.repeat(20_000) }),
    });
    expect(response.statusCode).toBe(413);
  });

  it('menolak honeypot terisi', async () => {
    expect(
      (await subscribe(`${prefix}honeypot@example.com`, { website: 'https://bot.example' })).statusCode,
    ).toBe(400);
  });

  it('membatasi laju per IP', async () => {
    const ip = '10.77.77.77';
    for (let index = 0; index < 5; index += 1) {
      expect((await subscribe(`${prefix}rate-${index}-${Date.now()}@example.com`, {}, ip)).statusCode).toBe(200);
    }
    expect((await subscribe(`${prefix}rate-blocked-${Date.now()}@example.com`, {}, ip)).statusCode).toBe(429);
  });
});
