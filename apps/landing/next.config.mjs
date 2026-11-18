/** @type {import('next').NextConfig} */
const nextConfig = {
  reactStrictMode: true,
  output: 'standalone',
  transpilePackages: ['@pos/shared'],
  images: { unoptimized: true },
};

export default nextConfig;
