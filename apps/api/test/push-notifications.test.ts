import { generateKeyPairSync, randomUUID } from 'node:crypto';
import { writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';

import { buildApp } from '../src/app';
import { prismaAdmin } from '../src/lib/prisma';
import { FcmPushSender, fakePushOutbox, notifyServiceRequest } from '../src/lib/push';
import { runWithTenantContext } from '../src/lib/tenant-context';

type TestApp = Awaited<ReturnType<typeof buildApp>>;

describe('push notification panggilan pelayan', () => {
  let app: TestApp;
  let tenantId = '';
  type Role = 'OWNER' | 'CASHIER' | 'KITCHEN';
  const staff = {} as Record<Role, { id: string; sv: number; storeId: string; name: string }>;
  const tokens: string[] = [];

  beforeAll(async () => {
    app = await buildApp();
    await app.ready();
    const tenant = await prismaAdmin.tenant.findUniqueOrThrow({ where: { slug: 'kopisore' } });
    tenantId = tenant.id;
    for (const role of ['OWNER', 'CASHIER', 'KITCHEN'] as const) {
      const row = await prismaAdmin.staff.findFirstOrThrow({ where: { tenantId, role, isActive: true } });
      staff[role] = { id: row.id, sv: row.sessionVersion, storeId: row.storeId, name: row.name };
    }
  });

  afterEach(async () => {
    await prismaAdmin.deviceToken.deleteMany({ where: { token: { in: tokens } } });
  });

  afterAll(async () => {
    await app.close();
  });

  function token(prefix = 'tok') {
    const value = `${prefix}-${randomUUID()}`;
    tokens.push(value);
    return value;
  }

  function as(role: Role, url: string, payload: unknown) {
    const s = staff[role];
    const jwt = app.jwt.sign({ sv: s.sv, sub: s.id, tenantId, storeId: s.storeId, name: s.name, role });
    return app.inject({
      method: 'POST',
      url,
      headers: { host: 'kopisore.localhost', authorization: `Bearer ${jwt}` },
      payload: payload as object,
    });
  }

  it('mendaftarkan token, memindahkannya ke staf yang login terakhir, lalu menghapusnya', async () => {
    const value = token();
    expect((await as('OWNER', '/api/v1/devices/push-token', { token: value, platform: 'ANDROID' })).statusCode).toBe(200);
    expect(await prismaAdmin.deviceToken.findMany({ where: { token: value } })).toMatchObject([{ staffId: staff.OWNER.id, platform: 'ANDROID' }]);

    // Perangkat yang sama dipakai login staf lain: token tetap satu baris.
    expect((await as('CASHIER', '/api/v1/devices/push-token', { token: value, platform: 'ANDROID' })).statusCode).toBe(200);
    expect(await prismaAdmin.deviceToken.findMany({ where: { token: value } })).toMatchObject([{ staffId: staff.CASHIER.id }]);

    expect((await as('CASHIER', '/api/v1/devices/push-token/remove', { token: value })).statusCode).toBe(200);
    expect(await prismaAdmin.deviceToken.count({ where: { token: value } })).toBe(0);

    expect((await as('OWNER', '/api/v1/devices/push-token', { token: '', platform: 'ANDROID' })).statusCode).toBe(400);
  });

  it('mengirim ke semua staf aktif kecuali Dapur dan menghapus token yang tidak berlaku', async () => {
    const owner = token();
    const kitchen = token();
    const stale = token('invalid');
    await prismaAdmin.deviceToken.createMany({
      data: [
        { tenantId, staffId: staff.OWNER.id, token: owner, platform: 'ANDROID' },
        { tenantId, staffId: staff.KITCHEN.id, token: kitchen, platform: 'ANDROID' },
        { tenantId, staffId: staff.CASHIER.id, token: stale, platform: 'ANDROID' },
      ],
    });
    const before = fakePushOutbox().length;

    await runWithTenantContext({ tenantId, tenantSlug: 'kopisore', source: 'public' }, () =>
      notifyServiceRequest({ storeName: 'Kopi Sore', tableName: 'Meja 01', type: 'WAITER' }),
    );

    const sent = fakePushOutbox().slice(before);
    expect(sent.map((message) => message.token).sort()).toEqual([owner, stale].sort());
    expect(sent[0]).toMatchObject({ title: 'Meja 01 · Panggil pelayan', body: 'Kopi Sore' });
    expect(await prismaAdmin.deviceToken.count({ where: { token: stale } })).toBe(0);
    expect(await prismaAdmin.deviceToken.count({ where: { token: owner } })).toBe(1);
  });
});

describe('FcmPushSender', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('menukar JWT service account lalu mengirim pesan berprioritas tinggi; token tidak terdaftar dilaporkan', async () => {
    const { privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
    const path = join(tmpdir(), `fcm-${randomUUID()}.json`);
    writeFileSync(path, JSON.stringify({
      project_id: 'ubykasir',
      client_email: 'push@ubykasir.iam.gserviceaccount.com',
      private_key: privateKey.export({ type: 'pkcs8', format: 'pem' }),
      token_uri: 'https://oauth2.googleapis.com/token',
    }));
    const calls: Array<{ url: string; init: RequestInit }> = [];
    vi.stubGlobal('fetch', async (url: string, init: RequestInit) => {
      calls.push({ url, init });
      if (url.endsWith('/token')) return new Response(JSON.stringify({ access_token: 'akses', expires_in: 3600 }));
      const body = JSON.parse(String(init.body));
      if (body.message.token === 'mati') {
        return new Response(JSON.stringify({ error: { status: 'NOT_FOUND', details: [{ errorCode: 'UNREGISTERED' }] } }), { status: 404 });
      }
      return new Response('{}');
    });

    const sender = new FcmPushSender(path);
    const result = await sender.send(['hidup', 'mati'], { title: 'Meja 01 · Minta bill', body: 'Kopi Sore' });

    expect(result.invalid).toEqual(['mati']);
    const [tokenCall, send] = calls as [(typeof calls)[0], (typeof calls)[0]];
    expect(tokenCall.url).toBe('https://oauth2.googleapis.com/token');
    expect(String(tokenCall.init.body)).toContain('grant_type=urn%3Aietf%3Aparams%3Aoauth%3Agrant-type%3Ajwt-bearer');
    expect(send.url).toBe('https://fcm.googleapis.com/v1/projects/ubykasir/messages:send');
    expect((send.init.headers as Record<string, string>).authorization).toBe('Bearer akses');
    expect(JSON.parse(String(send.init.body))).toEqual({
      message: {
        token: 'hidup',
        notification: { title: 'Meja 01 · Minta bill', body: 'Kopi Sore' },
        android: { priority: 'HIGH', notification: { channel_id: 'service_calls', sound: 'default' } },
        apns: { payload: { aps: { sound: 'default' } } },
        data: { type: 'service_request' },
      },
    });
    // Token akses dipakai ulang sampai kedaluwarsa.
    expect(calls.filter((call) => call.url.endsWith('/token'))).toHaveLength(1);
  });
});
