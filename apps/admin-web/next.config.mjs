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
  transpilePackages: ['@pos/shared', '@pos/ui'],
  images: { unoptimized: true },
};

export default nextConfig;
