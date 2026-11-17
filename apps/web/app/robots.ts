import type { MetadataRoute } from 'next';

const base = (process.env.PUBLIC_APP_URL ?? 'http://localhost:3000').replace(/\/$/, '');

export default function robots(): MetadataRoute.Robots {
  return {
    rules: [{ userAgent: '*', allow: '/', disallow: ['/app/', '/login', '/setup-owner'] }],
    sitemap: `${base}/sitemap.xml`,
    host: base,
  };
}
