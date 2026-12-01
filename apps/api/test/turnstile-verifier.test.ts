import { randomUUID } from 'node:crypto';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';

import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { TurnstileVerifier } from '../src/lib/captcha';

const SECRET = 'secret-uji';
const HOSTNAME = 'auth.loka.example';
const ACTION = 'register';

/** Server siteverify palsu: perilaku dipilih dari awalan token. */
function siteverify(token: string, secret: string | null) {
  if (secret !== SECRET || !token.startsWith('ok-')) return { success: false, 'error-codes': ['invalid-input-response'] };
  if (token.startsWith('ok-host-')) return { success: true, hostname: 'evil.example', action: ACTION };
  if (token.startsWith('ok-action-')) return { success: true, hostname: HOSTNAME, action: 'login' };
  return { success: true, hostname: HOSTNAME, action: ACTION };
}

describe('verifier Cloudflare Turnstile (server siteverify palsu)', () => {
  let server: Server;
  let url = '';
  let lastBody = new URLSearchParams();

  beforeAll(async () => {
    server = createServer((request, response) => {
      let raw = '';
      request.on('data', (chunk) => (raw += chunk));
      request.on('end', () => {
        lastBody = new URLSearchParams(raw);
        const path = request.url ?? '';
        if (path === '/lambat') return void setTimeout(() => response.end('{}'), 1_000);
        if (path === '/rusak') return void response.end('<html>bukan json');
        response.setHeader('content-type', 'application/json');
        response.end(JSON.stringify(siteverify(lastBody.get('response') ?? '', lastBody.get('secret'))));
      });
    });
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    url = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  });
  afterAll(async () => {
    server.closeAllConnections();
    await new Promise((resolve) => server.close(resolve));
  });

  const verifier = (path = '/siteverify') =>
    new TurnstileVerifier({ secret: SECRET, url: `${url}${path}`, hostname: HOSTNAME, action: ACTION, timeoutMs: 200 });
  const token = (prefix = 'ok-') => `${prefix}${randomUUID()}`;

  it('token benar diterima dan secret serta IP dikirim ke siteverify', async () => {
    expect(await verifier().verify(token(), '203.0.113.9')).toBe(true);
    expect(lastBody.get('secret')).toBe(SECRET);
    expect(lastBody.get('remoteip')).toBe('203.0.113.9');
  });

  it('token salah (success false) ditolak', async () => {
    expect(await verifier().verify(token('salah-'))).toBe(false);
  });

  it('hostname salah ditolak', async () => {
    expect(await verifier().verify(token('ok-host-'))).toBe(false);
  });

  it('action salah ditolak', async () => {
    expect(await verifier().verify(token('ok-action-'))).toBe(false);
  });

  it('timeout ditolak', async () => {
    expect(await verifier('/lambat').verify(token())).toBe(false);
  });

  it('respons rusak ditolak', async () => {
    expect(await verifier('/rusak').verify(token())).toBe(false);
  });

  it('galat jaringan ditolak', async () => {
    const down = new TurnstileVerifier({ secret: SECRET, url: 'http://127.0.0.1:1/siteverify', hostname: HOSTNAME, action: ACTION, timeoutMs: 200 });
    expect(await down.verify(token())).toBe(false);
  });

  it('token yang sama ditolak pada pemakaian kedua', async () => {
    const reused = token();
    expect(await verifier().verify(reused)).toBe(true);
    expect(await verifier().verify(reused)).toBe(false);
  });
});
