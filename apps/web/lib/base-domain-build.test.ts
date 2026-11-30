// @vitest-environment node
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

import { NextRequest } from 'next/server';
import { afterEach, describe, expect, it } from 'vitest';

import { middleware as adminMiddleware } from '../../admin-web/middleware';
import { middleware as landingMiddleware } from '../../landing/middleware';
import { middleware as webMiddleware } from '../middleware';

const appsDir = fileURLToPath(new URL('../../', import.meta.url));

function loadConfig(app: string, env: Record<string, string>) {
  return spawnSync(process.execPath, ['--input-type=module', '-e', `await import('./${app}/next.config.mjs')`], {
    cwd: appsDir,
    env: { PATH: process.env.PATH ?? '', ...env } as unknown as NodeJS.ProcessEnv,
    encoding: 'utf8',
  });
}

describe('NEXT_PUBLIC_BASE_DOMAIN wajib di produksi', () => {
  it.each(['web', 'admin-web', 'landing'])('build produksi %s gagal dengan galat jelas bila kosong', (app) => {
    const result = loadConfig(app, { NODE_ENV: 'production', NEXT_PUBLIC_BASE_DOMAIN: '' });
    expect(result.status).not.toBe(0);
    expect(result.stderr).toContain('NEXT_PUBLIC_BASE_DOMAIN wajib diisi untuk build produksi');
  });

  it.each(['web', 'admin-web', 'landing'])('build produksi %s lolos bila diisi (kontrol positif)', (app) => {
    const result = loadConfig(app, { NODE_ENV: 'production', NEXT_PUBLIC_BASE_DOMAIN: 'example.com' });
    expect(result.stderr).not.toContain('NEXT_PUBLIC_BASE_DOMAIN wajib diisi');
    expect(result.status).toBe(0);
  });

  it.each(['web', 'admin-web', 'landing'])('dev %s boleh tanpa base domain', (app) => {
    const result = loadConfig(app, { NODE_ENV: 'development', NEXT_PUBLIC_BASE_DOMAIN: '' });
    expect(result.status).toBe(0);
  });
});

describe('middleware tanpa base domain', () => {
  const saved = { NODE_ENV: process.env.NODE_ENV, NEXT_PUBLIC_BASE_DOMAIN: process.env.NEXT_PUBLIC_BASE_DOMAIN };
  afterEach(() => {
    Object.assign(process.env, saved);
  });

  const entries = [
    ['web', webMiddleware, 'kopisore.example.com'],
    ['admin', adminMiddleware, 'admin.example.com'],
    ['landing', landingMiddleware, 'example.com'],
  ] as const;

  it.each(entries)('%s menolak 404 di produksi', async (_name, run, host) => {
    Object.assign(process.env, { NODE_ENV: 'production', NEXT_PUBLIC_BASE_DOMAIN: '' });
    const response = await run(new NextRequest('http://placeholder.local/login', { headers: { host } }));
    expect(response.status).toBe(404);
  });

  it.each(entries)('%s melewati pemeriksaan di dev', async (_name, run, host) => {
    Object.assign(process.env, { NODE_ENV: 'development', NEXT_PUBLIC_BASE_DOMAIN: '' });
    const response = await run(new NextRequest('http://placeholder.local/login', { headers: { host } }));
    expect(response.headers.get('x-middleware-next')).toBe('1');
  });
});
