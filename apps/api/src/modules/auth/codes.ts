import { resendCodeSchema } from '@pos/shared';

import { getEnv } from '../../env';
import { hasForeignOrigin, serializeCentralCookie } from '../../lib/browser-auth';
import { badRequest, forbidden } from '../../lib/errors';
import { success } from '../../lib/http';
import { prismaAdmin } from '../../lib/prisma';
import { cookiesAreSecure, readCookie } from '../../lib/session-cookies';
import { getTenantContext } from '../../lib/tenant-context';
import { CHALLENGE_COOKIE, CHALLENGE_COOKIE_SECONDS, challengeOwner, issueCode } from '../../lib/verification-codes';
import type { AppInstance } from '../../types';

import { registeredNotice } from './register';

/**
 * Kirim ulang kode untuk challenge yang sedang berjalan (cookie). Jeda 60 detik dan batas per jam berlaku di layanan kode.
 * LOGIN hanya untuk challenge LOGIN yang sudah ada (password sudah benar); REGISTER dan RESET selalu membalas sama.
 */
export async function codeRoutes(app: AppInstance): Promise<void> {
  app.post(
    '/auth/code/resend',
    { config: { rateLimit: { max: getEnv().AUTH_RATE_LIMIT_MAX, timeWindow: '1 minute' } }, bodyLimit: 1024 },
    async (request, reply) => {
      reply.header('cache-control', 'no-store');
      const env = getEnv();
      if (getTenantContext()?.tenantSlug) throw badRequest('Kode hanya melalui domain pusat.');
      if (hasForeignOrigin(request, env.AUTH_CENTRAL_URL)) throw forbidden();
      const parsed = resendCodeSchema.safeParse(request.body);
      if (!parsed.success) throw badRequest('Data tidak valid.');
      const { email, purpose } = parsed.data;
      const owner = await challengeOwner(readCookie(request.headers.cookie, CHALLENGE_COOKIE));
      if (!owner || owner.email !== email || owner.purpose !== purpose) {
        throw badRequest('Sesi kode berakhir. Mulai lagi dari awal.', { field: 'session' });
      }
      const registered = (await prismaAdmin.accountIdentity.count({ where: { email } })) > 0;
      const { challenge } = await issueCode({
        email,
        purpose,
        ip: request.ip,
        // Email tanpa akun (RESET) tidak menerima apa pun; email terdaftar (REGISTER) menerima pemberitahuan, bukan kode.
        send: purpose !== 'RESET' || registered,
        ...(purpose === 'REGISTER' && registered ? { notice: registeredNotice(env.AUTH_CENTRAL_URL) } : {}),
      });
      reply.header('set-cookie', serializeCentralCookie(CHALLENGE_COOKIE, challenge, CHALLENGE_COOKIE_SECONDS, cookiesAreSecure()));
      return success({ sent: true });
    },
  );
}
