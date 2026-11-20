import { newsletterSubscribeSchema } from '@pos/shared';

import { badRequest, rateLimited } from '../../lib/errors';
import { success } from '../../lib/http';
import { prismaAdmin } from '../../lib/prisma';
import type { AppInstance } from '../../types';

const WINDOW_MS = 15 * 60_000;
const MAX_ATTEMPTS = 5;
const attempts = new Map<string, { count: number; resetAt: number }>();

function assertRateLimit(ip: string): void {
  const now = Date.now();
  const current = attempts.get(ip);
  if (!current || current.resetAt <= now) {
    attempts.set(ip, { count: 1, resetAt: now + WINDOW_MS });
    return;
  }
  if (current.count >= MAX_ATTEMPTS) {
    throw rateLimited('Terlalu banyak permintaan. Coba lagi nanti.');
  }
  current.count += 1;
  attempts.set(ip, current);
}

export async function newsletterRoutes(app: AppInstance): Promise<void> {
  app.post(
    '/public/newsletter',
    {
      bodyLimit: 16 * 1024,
      schema: {
        tags: ['Public'],
        summary: 'Daftar newsletter',
        body: newsletterSubscribeSchema,
      },
    },
    async (request) => {
      assertRateLimit(request.ip);
      if (request.body.website.trim().length > 0) {
        throw badRequest('Permintaan tidak valid.');
      }

      const email = request.body.email.trim().toLowerCase();
      try {
        await prismaAdmin.newsletterSubscriber.upsert({
          where: { email },
          update: {},
          create: {
            email,
            consentAt: new Date(),
            source: request.body.source,
          },
        });
      } catch {
        throw rateLimited('Permintaan tidak dapat diproses saat ini.');
      }

      return success({ subscribed: true });
    },
  );
}
