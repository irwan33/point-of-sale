import http from 'node:http';
import net from 'node:net';

function forwardedHeaders(request, host, proto) {
  return {
    ...request.headers,
    host,
    'x-forwarded-host': host,
    'x-forwarded-proto': proto,
  };
}

/** Proxy HTTP + WebSocket ke 127.0.0.1:<target.port>; selectTarget(request) -> { port } | { serve(req, res) -> bool, fallback } | null. */
export function createProxyServer(selectTarget, forwardedProto) {
  const server = http.createServer(async (request, response) => {
    const host = request.headers.host ?? '';
    let target = selectTarget(request);

    if (!target) {
      response.writeHead(404, { 'content-type': 'text/plain; charset=utf-8' });
      response.end('Host tidak valid.');
      return;
    }
    // Target lokal (mis. file statis): serve() -> false berarti tidak ada, lanjut ke target.fallback.
    if (target.serve) {
      if (await target.serve(request, response)) return;
      target = target.fallback;
    }

    const upstream = http.request(
      {
        hostname: '127.0.0.1',
        port: target.port,
        method: request.method,
        path: request.url,
        headers: forwardedHeaders(request, host, forwardedProto),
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

    const proxied = target?.serve ? target.fallback : target;
    if (!proxied) {
      socket.end('HTTP/1.1 404 Not Found\r\n\r\n');
      return;
    }

    const connection = net.connect(proxied.port, '127.0.0.1', () => {
      const headers = forwardedHeaders(request, host, forwardedProto);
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

  return server;
}
