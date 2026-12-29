// Gateway produksi untuk hosting cPanel/LiteSpeed. Hosting bersama membatasi thread akun (~35-40) dan
// menyalakan satu salinan aplikasi per domain, jadi semua di domain utama: landing (HTML statis dari
// scripts/build-deploy.sh), masuk/daftar (web), /admin (admin-web dengan ADMIN_BASE_PATH=/admin), dan
// /api (API, satu proses dengan gateway). Subdomain toko memakai scripts/tenant-proxy.mjs yang
// meneruskan ke port internal gateway.
import { spawn } from 'node:child_process';
import http from 'node:http';
import { createReadStream, existsSync } from 'node:fs';
import { stat } from 'node:fs/promises';
import net from 'node:net';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

import { resolveHost } from '../packages/shared/dist/index.js';
import { createProxyServer } from './proxy-core.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
// Variabel produksi dari <root>/.env (tidak menimpa variabel yang sudah diset Passenger/cPanel).
if (existsSync(path.join(root, '.env'))) process.loadEnvFile(path.join(root, '.env'));

const baseDomain = (process.env.BASE_DOMAIN ?? '').trim();
if (!baseDomain) throw new Error('BASE_DOMAIN wajib diisi untuk gateway.');
const adminSubdomain = (process.env.ADMIN_SUBDOMAIN ?? 'admin').trim();

// Port internal: server bersama dipakai banyak akun, jadi pakai blok port yang bisa diganti lewat env.
const portBase = Number(process.env.GATEWAY_PORT_BASE ?? 47100);
const nextApp = (name) => path.join(root, 'apps', name, '.next/standalone/apps', name, 'server.js');
const landingRoot = path.join(root, 'apps/landing/static-site');
const services = {
  api: { port: portBase },
  web: { port: portBase + 1, script: nextApp('web') },
  admin: { port: portBase + 2, script: nextApp('admin-web') },
};
services.landing = { serve: serveLanding, fallback: services.web };
const internalPort = Number(process.env.GATEWAY_INTERNAL_PORT ?? portBase - 1);

Object.assign(process.env, {
  API_HOST: '127.0.0.1',
  API_PORT: String(services.api.port),
  API_INTERNAL_URL: `http://127.0.0.1:${services.api.port}`,
});

const children = [];

// Anak berhenti sendiri bila gateway mati tanpa sempat mematikannya (mis. SIGKILL dari LiteSpeed);
// tanpa ini anak yatim terus memegang port dan start berikutnya gagal EADDRINUSE (502).
const EXIT_WITH_PARENT = `--import=data:text/javascript,${encodeURIComponent(
  'const parent=process.ppid;setInterval(()=>{if(process.ppid!==parent)process.exit(0)},2000).unref();',
)}`;

function start(name, service) {
  const child = spawn(process.execPath, [EXIT_WITH_PARENT, service.script], {
    cwd: path.dirname(service.script),
    env: { ...process.env, HOSTNAME: '127.0.0.1', PORT: String(service.port) },
    stdio: 'inherit',
  });
  // shortcut: satu layanan mati -> gateway ikut berhenti dan Passenger menyalakan ulang semuanya
  // pada permintaan berikutnya; ganti dengan restart per layanan bila sering terjadi.
  child.on('exit', (code, signal) => {
    process.stderr.write(
      `Layanan ${name} berhenti (code ${code}, signal ${signal}); gateway berhenti.\n`,
    );
    shutdown(1);
  });
  children.push(child);
}

function shutdown(code) {
  process.exit(code);
}
// API (server.js) juga menangani SIGTERM lalu process.exit; apa pun jalur keluarnya, anak ikut dimatikan.
process.on('exit', () => {
  for (const child of children) if (child.exitCode === null) child.kill('SIGTERM');
});
process.on('SIGTERM', () => shutdown(0));
process.on('SIGINT', () => shutdown(0));

const CONTENT_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json',
  '.txt': 'text/plain; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.avif': 'image/avif',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
};

/** File landing statis; false = bukan file landing (mis. /masuk, aset web), diteruskan ke web. */
async function serveLanding(request, response) {
  if (request.method !== 'GET' && request.method !== 'HEAD') return false;
  let pathname;
  try {
    pathname = decodeURIComponent(new URL(request.url ?? '/', 'http://landing').pathname);
  } catch {
    return false;
  }
  const base = path.resolve(landingRoot, `.${pathname}`);
  // Path traversal: hanya file di dalam static-site.
  if (base !== landingRoot && !base.startsWith(landingRoot + path.sep)) return false;
  for (const file of [base, `${base}.html`, path.join(base, 'index.html')]) {
    const info = await stat(file).catch(() => null);
    if (!info?.isFile()) continue;
    response.writeHead(200, {
      'content-type': CONTENT_TYPES[path.extname(file)] ?? 'application/octet-stream',
      'content-length': info.size,
      'cache-control': pathname.startsWith('/_next/static/')
        ? 'public, max-age=31536000, immutable'
        : 'no-cache',
      'x-content-type-options': 'nosniff',
    });
    if (request.method === 'HEAD') response.end();
    else createReadStream(file).pipe(response);
    return true;
  }
  return false;
}

function selectTarget(request) {
  if (request.url?.startsWith('/api/') || request.url?.startsWith('/internal/'))
    return services.api;
  const host = request.headers['x-forwarded-host'] ?? request.headers.host ?? '';
  const resolved = resolveHost(Array.isArray(host) ? host[0] : host, baseDomain, adminSubdomain);
  if (resolved.kind === 'root') {
    const pathname = request.url?.split('?')[0] ?? '/';
    return pathname === '/admin' || pathname.startsWith('/admin/')
      ? services.admin
      : services.landing;
  }
  if (resolved.kind === 'admin') return services.admin;
  // Tenant dan host pusat (AUTH_CENTRAL_URL, mis. auth.<domain>) ke web; middleware web menolak host lain.
  return services.web;
}

function waitForPort(port, deadline) {
  return new Promise((resolve, reject) => {
    const attempt = () => {
      const socket = net.connect(port, '127.0.0.1', () => {
        socket.end();
        resolve();
      });
      socket.on('error', () => {
        socket.destroy();
        if (Date.now() > deadline) reject(new Error(`Port ${port} tidak siap.`));
        else setTimeout(attempt, 250);
      });
    };
    attempt();
  });
}

// Tunggu proses lama melepas port (setelah idle-exit) sebelum layanan baru mendengarkan di sana.
function waitForPortFree(port, deadline) {
  return new Promise((resolve, reject) => {
    const attempt = () => {
      const socket = net.connect(port, '127.0.0.1', () => {
        socket.destroy();
        if (Date.now() > deadline) reject(new Error(`Port ${port} masih dipakai proses lama.`));
        else setTimeout(attempt, 250);
      });
      socket.on('error', () => {
        socket.destroy();
        resolve();
      });
    };
    attempt();
  });
}

// Passenger mengambil alih listen() pertama, jadi gateway listen sebelum API (yang juga listen).
// Selama layanan belum siap, proxy membalas 502.
const server = createProxyServer(selectTarget, process.env.GATEWAY_FORWARDED_PROTO ?? 'https');
server.listen(Number(process.env.PORT ?? 3000));
// lsnode (LiteSpeed) mengambil alih listen() pertama lalu mengabaikan semua listen() berikutnya;
// kembalikan listen asli agar API dan port internal benar-benar mendengarkan.
http.Server.prototype.listen = net.Server.prototype.listen;

try {
  // API satu proses dengan gateway; cwd apps/api agar STORAGE_DIR relatif sama seperti di Docker.
  process.chdir(path.join(root, 'apps/api'));
  await import(pathToFileURL(path.join(root, 'apps/api/dist/server.js')).href);
  await waitForPort(services.api.port, Date.now() + 60_000);
  // Bergiliran: start serentak menabrak batas thread akun ("OS can't spawn worker thread").
  for (const name of ['web', 'admin']) {
    await waitForPortFree(services[name].port, Date.now() + 20_000);
    start(name, services[name]);
    await waitForPort(services[name].port, Date.now() + 60_000);
  }
  // Port internal untuk scripts/tenant-proxy.mjs, dibuka setelah semua layanan siap: tenant-proxy
  // memakai port ini sebagai tanda gateway sudah bisa melayani.
  await waitForPortFree(internalPort, Date.now() + 20_000);
  createProxyServer(selectTarget, 'https').listen(internalPort, '127.0.0.1');
  process.stdout.write(`Gateway siap untuk ${baseDomain}.\n`);
} catch (error) {
  process.stderr.write(`${error.message}\n`);
  shutdown(1);
}
