import http from 'node:http';
import net from 'node:net';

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
  if (request.url?.startsWith('/api/')) {
    return targets.api;
  }

  const host =
    request.headers['x-forwarded-host'] ?? request.headers.host ?? '';
  const resolved = resolveHost(
    Array.isArray(host) ? host[0] : host,
    baseDomain,
    adminSubdomain,
  );

  if (resolved.kind === 'invalid') {
    return null;
  }

  return resolved.kind === 'admin' ? targets.admin : targets.web;
}

function forwardedHeaders(request, host) {
  return {
    ...request.headers,
    host,
    'x-forwarded-host': host,
    'x-forwarded-proto': 'http',
  };
}

const server = http.createServer((request, response) => {
  const host = request.headers.host ?? '';
  const target = selectTarget(request);

  if (!target) {
    response.writeHead(400, { 'content-type': 'text/plain; charset=utf-8' });
    response.end('Host tidak valid.');
    return;
  }

  const upstream = http.request(
    {
      hostname: '127.0.0.1',
      port: target.port,
      method: request.method,
      path: request.url,
      headers: forwardedHeaders(request, host),
    },
    (upstreamResponse) => {
      response.writeHead(upstreamResponse.statusCode ?? 502, upstreamResponse.headers);
      upstreamResponse.pipe(response);
    },
  );

  upstream.on('error', (error) => {
    response.writeHead(502, { 'content-type': 'text/plain; charset=utf-8' });
    response.end(`Upstream tidak tersedia: ${error.message}`);
  });

  request.pipe(upstream);
});

server.on('upgrade', (request, socket, head) => {
  const host = request.headers.host ?? '';
  const target = selectTarget(request);

  if (!target) {
    socket.end('HTTP/1.1 400 Bad Request\r\n\r\n');
    return;
  }

  const connection = net.connect(target.port, '127.0.0.1', () => {
    const headers = forwardedHeaders(request, host);
    const lines = [`${request.method} ${request.url} HTTP/1.1`];
    for (const [key, value] of Object.entries(headers)) {
      if (Array.isArray(value)) {
        for (const item of value) {
          lines.push(`${key}: ${item}`);
        }
      } else if (value !== undefined) {
        lines.push(`${key}: ${value}`);
      }
    }
    connection.write(`${lines.join('\r\n')}\r\n\r\n`);
    if (head.length > 0) {
      connection.write(head);
    }
    socket.pipe(connection).pipe(socket);
  });

  connection.on('error', () => socket.end());
  socket.on('error', () => connection.end());
});

server.listen(proxyPort, () => {
  process.stdout.write(
    `Proxy lokal siap di http://*.${baseDomain}:${proxyPort} (admin: ${adminSubdomain}.${baseDomain})\n`,
  );
});
