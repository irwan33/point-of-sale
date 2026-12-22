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
import { registerBillingCronRoute } from './modules/billing/cron-route';
import { registerRoutes } from './routes';

const logSerializers = {
  req(request: { method: string; url: string; hostname?: string; ip?: string }) {
    const queryIndex = request.url.indexOf('?');
    return {
      method: request.method,
      url: queryIndex === -1 ? request.url : `${request.url.slice(0, queryIndex)}?[redacted]`,
      hostname: request.hostname,
      remoteAddress: request.ip,
    };
  },
};

export async function buildApp(options: { logStream?: NodeJS.WritableStream } = {}) {
  const env = getEnv();
  const app = Fastify({
    logger: options.logStream
      ? { level: 'trace', stream: options.logStream, serializers: logSerializers }
      : env.NODE_ENV === 'test'
        ? false
        : { level: env.LOG_LEVEL, serializers: logSerializers },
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
    ['image/jpeg', 'image/png', 'image/webp', 'application/pdf'],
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

  await registerBillingCronRoute(app);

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
