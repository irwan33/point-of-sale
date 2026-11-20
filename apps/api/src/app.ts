import { API_PREFIX } from '@pos/shared';
import Fastify from 'fastify';
import {
  serializerCompiler,
  validatorCompiler,
  type ZodTypeProvider,
} from 'fastify-type-provider-zod';

import { getEnv } from './env';
import { success } from './lib/http';
import { prisma } from './lib/prisma';
import { registerAuth } from './plugins/auth';
import { registerTenantContext } from './plugins/tenant-context';
import { registerAdminAuth } from './plugins/admin-auth';
import { registerErrorHandler } from './plugins/error-handler';
import { registerSecurity } from './plugins/security';
import { registerSwagger } from './plugins/swagger';
import { registerRoutes } from './routes';

export async function buildApp() {
  const env = getEnv();
  const app = Fastify({
    logger: env.NODE_ENV === 'test' ? false : { level: env.LOG_LEVEL },
    trustProxy: env.domain.trustProxy,
    bodyLimit: env.JSON_BODY_LIMIT_BYTES,
  }).withTypeProvider<ZodTypeProvider>();

  app.setValidatorCompiler(validatorCompiler);
  app.setSerializerCompiler(serializerCompiler);

  await registerErrorHandler(app);
  await registerSecurity(app);
  await registerSwagger(app);
  await registerTenantContext(app);
  await registerAuth(app);
  await registerAdminAuth(app);

  app.addContentTypeParser(
    ['image/jpeg', 'image/png', 'application/pdf'],
    { parseAs: 'buffer' },
    (_request, body, done) => {
      done(null, body);
    },
  );

  app.get(
    '/health',
    {
      schema: {
        tags: ['Public'],
        summary: 'Health check',
      },
    },
    async () =>
      success({
        status: 'ok',
        timestamp: new Date().toISOString(),
      }),
  );

  await app.register(
    async (instance) => {
      const typed = instance.withTypeProvider<ZodTypeProvider>();
      await registerRoutes(typed);
    },
    { prefix: API_PREFIX },
  );

  app.addHook('onClose', async () => {
    await prisma.$disconnect();
  });

  return app;
}
