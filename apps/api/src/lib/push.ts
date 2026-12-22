import { createSign } from 'node:crypto';
import { readFileSync } from 'node:fs';

import { getEnv } from '../env';

import { prisma } from './prisma';

export type PushMessage = { title: string; body: string };

export interface PushSender {
  /** Mengirim ke tiap token; `invalid` = token yang tidak lagi terdaftar di FCM dan boleh dihapus. */
  send(tokens: string[], message: PushMessage): Promise<{ invalid: string[] }>;
}

const OUTBOX_LIMIT = 50;
const outbox: Array<PushMessage & { token: string }> = [];

/** Dev/tes tanpa kredensial: pesan disimpan di memori; token berawalan "invalid" dianggap tidak terdaftar. */
class FakePushSender implements PushSender {
  async send(tokens: string[], message: PushMessage) {
    for (const token of tokens) {
      outbox.push({ token, ...message });
      if (outbox.length > OUTBOX_LIMIT) outbox.shift();
    }
    return { invalid: tokens.filter((token) => token.startsWith('invalid')) };
  }
}

export function fakePushOutbox(): ReadonlyArray<PushMessage & { token: string }> {
  return outbox;
}

/** Produksi tanpa FCM_SERVICE_ACCOUNT_PATH: push mati, panggilan tetap tampil di aplikasi. */
class DisabledPushSender implements PushSender {
  async send() {
    return { invalid: [] };
  }
}

type ServiceAccount = { project_id: string; client_email: string; private_key: string; token_uri?: string };

const TOKEN_URI = 'https://oauth2.googleapis.com/token';
const SCOPE = 'https://www.googleapis.com/auth/firebase.messaging';
const TIMEOUT_MS = 5_000;

const base64url = (value: string | Buffer) => Buffer.from(value).toString('base64url');

/** FCM HTTP v1: JWT service account (RS256) ditukar ke token akses OAuth, lalu satu permintaan per token. */
export class FcmPushSender implements PushSender {
  private account: ServiceAccount | null = null;
  private access: { token: string; expiresAt: number } | null = null;

  constructor(private readonly path: string) {}

  private serviceAccount(): ServiceAccount {
    this.account ??= JSON.parse(readFileSync(this.path, 'utf8')) as ServiceAccount;
    return this.account;
  }

  private async accessToken(): Promise<string> {
    if (this.access && this.access.expiresAt > Date.now() + 60_000) return this.access.token;
    const account = this.serviceAccount();
    const tokenUri = account.token_uri ?? TOKEN_URI;
    const now = Math.floor(Date.now() / 1000);
    const unsigned = `${base64url(JSON.stringify({ alg: 'RS256', typ: 'JWT' }))}.${base64url(
      JSON.stringify({ iss: account.client_email, scope: SCOPE, aud: tokenUri, iat: now, exp: now + 3600 }),
    )}`;
    const signature = createSign('RSA-SHA256').update(unsigned).sign(account.private_key);
    const response = await fetch(tokenUri, {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer',
        assertion: `${unsigned}.${base64url(signature)}`,
      }).toString(),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    if (!response.ok) throw new Error(`FCM_AUTH_${response.status}`);
    const result = (await response.json()) as { access_token: string; expires_in: number };
    this.access = { token: result.access_token, expiresAt: Date.now() + result.expires_in * 1000 };
    return result.access_token;
  }

  async send(tokens: string[], message: PushMessage) {
    const invalid: string[] = [];
    if (tokens.length === 0) return { invalid };
    const access = await this.accessToken();
    const url = `https://fcm.googleapis.com/v1/projects/${this.serviceAccount().project_id}/messages:send`;
    // Berurutan: jumlah perangkat per toko kecil dan batas thread hosting ketat.
    for (const token of tokens) {
      const response = await fetch(url, {
        method: 'POST',
        headers: { authorization: `Bearer ${access}`, 'content-type': 'application/json' },
        body: JSON.stringify({
          message: {
            token,
            notification: message,
            android: { priority: 'HIGH', notification: { channel_id: 'service_calls', sound: 'default' } },
            apns: { payload: { aps: { sound: 'default' } } },
            data: { type: 'service_request' },
          },
        }),
        signal: AbortSignal.timeout(TIMEOUT_MS),
      }).catch(() => null);
      if (response && (response.status === 404 || (response.status === 400 && (await response.text()).includes('UNREGISTERED')))) {
        invalid.push(token);
      }
    }
    return { invalid };
  }
}

let sender: PushSender | null = null;

function pushSender(): PushSender {
  if (sender) return sender;
  const env = getEnv();
  const path = env.FCM_SERVICE_ACCOUNT_PATH;
  sender = path ? new FcmPushSender(path) : env.NODE_ENV === 'production' ? new DisabledPushSender() : new FakePushSender();
  return sender;
}

const LABELS = { WAITER: 'Panggil pelayan', BILL: 'Minta bill' } as const;

/** Push ke perangkat staf aktif tenant (konteks permintaan) selain Dapur; token mati dihapus. */
export async function notifyServiceRequest(input: { storeName: string; tableName: string; type: 'WAITER' | 'BILL' }) {
  const devices = await prisma.deviceToken.findMany({
    where: { staff: { isActive: true, role: { not: 'KITCHEN' } } },
    select: { token: true },
  });
  const { invalid } = await pushSender().send(
    devices.map((device) => device.token),
    { title: `${input.tableName} · ${LABELS[input.type]}`, body: input.storeName },
  );
  if (invalid.length > 0) await prisma.deviceToken.deleteMany({ where: { token: { in: invalid } } });
}
