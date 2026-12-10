// Aplikasi Passenger untuk subdomain toko (mis. kopisore.<domain>). LiteSpeed menyalakan satu salinan
// aplikasi per domain, jadi subdomain hanya memakai penerus ringan (1 proses) ke port internal
// gateway (scripts/prod-gateway.mjs) di domain utama, bukan salinan penuh gateway.
import http from 'node:http';
import net from 'node:net';
import path from 'node:path';
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

import { createProxyServer } from './proxy-core.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
if (existsSync(path.join(root, '.env'))) process.loadEnvFile(path.join(root, '.env'));

const baseDomain = (process.env.BASE_DOMAIN ?? '').trim();
if (!baseDomain) throw new Error('BASE_DOMAIN wajib diisi untuk tenant-proxy.');
const portBase = Number(process.env.GATEWAY_PORT_BASE ?? 47100);
const gatewayPort = Number(process.env.GATEWAY_INTERNAL_PORT ?? portBase - 1);

function portOpen() {
  return new Promise((resolve) => {
    const socket = net.connect(gatewayPort, '127.0.0.1', () => {
      socket.end();
      resolve(true);
    });
    socket.on('error', () => resolve(false));
  });
}

let waking = null;
/** Gateway bisa ditidurkan Passenger; permintaan ke domain utama menyalakannya lagi. */
function ensureGateway() {
  waking ??= (async () => {
    if (await portOpen()) return;
    await fetch(`https://${baseDomain}/`, { method: 'HEAD' }).catch(() => undefined);
    const deadline = Date.now() + 90_000;
    while (!(await portOpen())) {
      if (Date.now() > deadline) throw new Error('Gateway tidak menyala.');
      await new Promise((resolve) => setTimeout(resolve, 500));
    }
  })().finally(() => {
    waking = null;
  });
  return waking;
}

const inner = createProxyServer(() => ({ port: gatewayPort }), 'https');
const server = http.createServer(async (request, response) => {
  try {
    await ensureGateway();
  } catch {
    response.writeHead(503, { 'content-type': 'text/plain; charset=utf-8', 'retry-after': '10' });
    response.end('Layanan sedang dinyalakan, coba lagi sebentar.');
    return;
  }
  inner.emit('request', request, response);
});
server.on('upgrade', (request, socket, head) => {
  ensureGateway().then(
    () => inner.emit('upgrade', request, socket, head),
    () => socket.destroy(),
  );
});
server.listen(Number(process.env.PORT ?? 3001));
