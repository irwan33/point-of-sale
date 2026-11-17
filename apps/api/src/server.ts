import { config } from 'dotenv';
import { fileURLToPath } from 'node:url';

config({ path: fileURLToPath(new URL('../../../.env', import.meta.url)) });
config({ path: fileURLToPath(new URL('../.env', import.meta.url)) });

const { buildApp } = await import('./app');
const { getEnv } = await import('./env');
const { startBillingJob } = await import('./modules/billing/jobs');

const env = getEnv();
const app = await buildApp();
const stopBillingJob = startBillingJob(app.log);

async function shutdown(signal: string): Promise<void> {
  app.log.info({ signal }, 'Menutup server');
  stopBillingJob();
  await app.close();
  process.exit(0);
}

process.on('SIGINT', () => {
  void shutdown('SIGINT');
});

process.on('SIGTERM', () => {
  void shutdown('SIGTERM');
});

try {
  await app.listen({
    host: env.API_HOST,
    port: env.API_PORT,
  });
} catch (error) {
  app.log.error(error);
  process.exit(1);
}
