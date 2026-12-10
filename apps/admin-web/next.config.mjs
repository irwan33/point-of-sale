import { config } from 'dotenv';
import { fileURLToPath } from 'node:url';

import { assertBaseDomainForBuild } from '../../scripts/assert-base-domain.mjs';

config({ path: fileURLToPath(new URL('../../.env', import.meta.url)) });
config({ path: fileURLToPath(new URL('./.env', import.meta.url)) });
assertBaseDomainForBuild(process.env, 'admin-web');

/** @type {import('next').NextConfig} */
const nextConfig = {
  reactStrictMode: true,
  output: 'standalone',
  // Hosting satu-domain (docs/deploy-cpanel.md): admin di <domain>/admin; kosong = admin.<domain>.
  basePath: process.env.ADMIN_BASE_PATH || undefined,
  transpilePackages: ['@pos/shared', '@pos/ui'],
  images: { unoptimized: true },
};

export default nextConfig;
