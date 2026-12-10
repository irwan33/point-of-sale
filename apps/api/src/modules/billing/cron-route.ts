import { createHash, timingSafeEqual } from 'node:crypto';

import type { FastifyInstance } from 'fastify';

import { getEnv } from '../../env';
import { notFound, unauthorized } from '../../lib/errors';
import { success } from '../../lib/http';
import { runBillingLifecycle } from './jobs';

function sameToken(given: string, expected: string): boolean {
  // Bandingkan digest (panjang sama) agar timingSafeEqual tidak membocorkan panjang token.
  const digest = (value: string) => createHash('sha256').update(value).digest();
  return timingSafeEqual(digest(given), digest(expected));
}

/**
 * Pemicu siklus langganan dari luar (Cron Job cPanel): di hosting yang menidurkan aplikasi,
 * setInterval internal bisa terlewat. Siklus idempoten (kunci GET_LOCK, tagihan unik per periode,
 * transisi berdasarkan status) dan bertahap per tahap, jadi aman dipanggil berulang atau terlambat.
 * Mati (404) bila BILLING_CRON_TOKEN kosong.
 */
export async function registerBillingCronRoute(app: FastifyInstance): Promise<void> {
  app.post('/internal/run-billing', { schema: { hide: true } }, async (request) => {
    const expected = getEnv().BILLING_CRON_TOKEN;
    if (!expected) throw notFound('Rute tidak ditemukan.');
    const given = request.headers['x-token'];
    if (typeof given !== 'string' || !sameToken(given, expected)) {
      throw unauthorized('Token cron tidak valid.');
    }
    const result = await runBillingLifecycle();
    request.log.info(result, 'Siklus langganan dari cron');
    return success(result);
  });
}
