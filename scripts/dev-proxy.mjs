import { createProxyServer } from './proxy-core.mjs';

import { resolveHost } from '../packages/shared/dist/index.js';

const baseDomain = (process.env.BASE_DOMAIN ?? '').trim();
if (!baseDomain) {
  throw new Error('BASE_DOMAIN wajib diisi untuk menjalankan proxy lokal.');
}

const adminSubdomain = (process.env.ADMIN_SUBDOMAIN ?? 'admin').trim();
const proxyPort = Number(process.env.PROXY_PORT ?? 3000);
const targets = {
  api: { port: Number(process.env.API_PORT ?? 4000) },
  web: { port: Number(process.env.POS_WEB_PORT ?? 3100) },
  admin: { port: Number(process.env.ADMIN_WEB_PORT ?? 3200) },
};

function selectTarget(request) {
  if (request.url?.startsWith('/api/') || request.url?.startsWith('/internal/')) {
    return targets.api;
  }

  const host = request.headers['x-forwarded-host'] ?? request.headers.host ?? '';
  const resolved = resolveHost(Array.isArray(host) ? host[0] : host, baseDomain, adminSubdomain);

  if (resolved.kind === 'invalid') {
    return null;
  }

  return resolved.kind === 'admin' ? targets.admin : targets.web;
}

const server = createProxyServer(selectTarget, 'http');

server.listen(proxyPort, () => {
  process.stdout.write(
    `Proxy lokal siap di http://*.${baseDomain}:${proxyPort} (admin: ${adminSubdomain}.${baseDomain})\n`,
  );
});
