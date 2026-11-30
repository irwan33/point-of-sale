import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

import { assertBaseDomainForBuild } from '../../scripts/assert-base-domain.mjs';

const rootEnv = fileURLToPath(new URL('../../.env', import.meta.url));
if (existsSync(rootEnv)) process.loadEnvFile(rootEnv);
assertBaseDomainForBuild(process.env, 'landing');

/** @type {import('next').NextConfig} */
const nextConfig = {
  reactStrictMode: true,
  output: 'standalone',
  transpilePackages: ['@pos/shared'],
  images: { unoptimized: true },
  async rewrites() {
    return [
      {
        source: '/api/v1/:path*',
        destination: `${process.env.API_INTERNAL_URL ?? 'http://127.0.0.1:4000'}/api/v1/:path*`,
      },
    ];
  },
};

export default nextConfig;
