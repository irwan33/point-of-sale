import { createHash, randomUUID } from 'node:crypto';

import { allowInsecureRequests, ClientSecretBasic, discovery } from 'openid-client';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { FakeOidcProvider } from './fake-provider';
import { validateReferenceToken } from './reference-validator';

const nonce = 'expected-nonce';
let provider: FakeOidcProvider;

async function currentJwks(): Promise<{ keys: Record<string, unknown>[] }> {
  const response = await fetch(provider.jwksUrl);
  return (await response.json()) as { keys: Record<string, unknown>[] };
}

async function validate(token: string, expectedNonce = nonce): Promise<Record<string, unknown>> {
  return validateReferenceToken(token, {
    jwks: await currentJwks(),
    issuer: provider.issuer,
    audience: provider.clientId,
    nonce: expectedNonce,
  });
}

async function rejects(token: string, expectedNonce = nonce): Promise<void> {
  await expect(validate(token, expectedNonce)).rejects.toBeTruthy();
}

describe('penyedia OIDC palsu', () => {
  beforeAll(async () => {
    provider = await FakeOidcProvider.start({
      clientId: 'fake-client',
      clientSecret: 'fake-secret',
      allowedRedirectUris: ['http://localhost/callback'],
    });
    provider.setClaims({ nonce });
  });

  afterAll(async () => {
    await provider.stop();
  });

  it('menyajikan discovery dan JWKS yang dapat dibaca openid-client', async () => {
    const config = await discovery(
      new URL(provider.issuer),
      provider.clientId,
      undefined,
      ClientSecretBasic(provider.clientSecret),
      { execute: [allowInsecureRequests] },
    );
    expect(config.serverMetadata().issuer).toBe(provider.issuer);
    expect(config.serverMetadata().jwks_uri).toBe(provider.jwksUrl);
    const jwks = await currentJwks();
    expect(jwks.keys).toHaveLength(1);
  });

  it('menerima ID token valid lewat alur authorization code dan PKCE', async () => {
    const state = randomUUID();
    const verifier = randomUUID();
    const challenge = createHash('sha256').update(verifier).digest('base64url');
    const authorize = new URL(provider.authorizationUrl);
    authorize.searchParams.set('response_type', 'code');
    authorize.searchParams.set('client_id', provider.clientId);
    authorize.searchParams.set('redirect_uri', 'http://localhost/callback');
    authorize.searchParams.set('scope', 'openid email profile');
    authorize.searchParams.set('state', state);
    authorize.searchParams.set('nonce', nonce);
    authorize.searchParams.set('code_challenge', challenge);
    authorize.searchParams.set('code_challenge_method', 'S256');
    const redirect = await fetch(authorize, { redirect: 'manual' });
    expect(redirect.status).toBe(302);
    const location = new URL(redirect.headers.get('location') ?? '');
    expect(location.searchParams.get('state')).toBe(state);
    const code = location.searchParams.get('code');
    expect(code).toBeTruthy();

    const tokenResponse = await fetch(provider.tokenUrl, {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        grant_type: 'authorization_code',
        client_id: provider.clientId,
        client_secret: provider.clientSecret,
        redirect_uri: 'http://localhost/callback',
        code: code ?? '',
        code_verifier: verifier,
      }),
    });
    expect(tokenResponse.status).toBe(200);
    const tokenBody = (await tokenResponse.json()) as { id_token: string };
    await expect(validate(tokenBody.id_token)).resolves.toMatchObject({
      sub: 'fake-sub',
      email: 'owner@example.com',
      email_verified: true,
    });
  });

  it('mengatur sub, email, aud, iss, exp, nonce, dan kid per tes', async () => {
    const token = await provider.createIdToken({
      sub: 'custom-sub',
      email: 'custom@example.com',
      emailVerified: true,
      aud: provider.clientId,
      iss: provider.issuer,
      exp: Math.floor(Date.now() / 1000) + 120,
      nonce,
      kid: provider.activeKid,
    });
    await expect(validate(token)).resolves.toMatchObject({
      sub: 'custom-sub',
      email: 'custom@example.com',
      email_verified: true,
    });
  });

  it('menolak tanda tangan salah, kid tidak dikenal, alg none, dan alg confusion', async () => {
    await rejects(await provider.createIdToken({ signing: 'wrong-signature' }));
    await rejects(await provider.createIdToken({ signing: 'unknown-kid' }));
    await rejects(await provider.createIdToken({ signing: 'alg-none' }));
    await rejects(await provider.createIdToken({ signing: 'hs256-public-key' }));
  });

  it('menolak nonce hilang, nonce salah, aud salah, iss salah, exp lampau, dan email_verified false', async () => {
    await rejects(await provider.createIdToken({ nonce: null }));
    await rejects(await provider.createIdToken({ nonce: 'wrong-nonce' }));
    await rejects(await provider.createIdToken({ aud: 'wrong-audience' }));
    await rejects(await provider.createIdToken({ iss: 'https://wrong-issuer.example' }));
    await rejects(await provider.createIdToken({ exp: Math.floor(Date.now() / 1000) - 60 }));
    await rejects(await provider.createIdToken({ emailVerified: false }));
  });

  it('menolak token tanpa sub atau email, azp salah, dan iat terlalu jauh di masa depan', async () => {
    await rejects(await provider.createIdToken({ sub: null, nonce }));
    await rejects(await provider.createIdToken({ email: null, nonce }));
    await rejects(await provider.createIdToken({ aud: [provider.clientId, 'other-client'], azp: 'wrong-azp', nonce }));
    await rejects(await provider.createIdToken({ iat: Math.floor(Date.now() / 1000) + 120, nonce }));
  });

  it('menerima rotasi kunci lama dan baru lalu menolak kunci lama setelah dihapus', async () => {
    const oldToken = await provider.createIdToken({ nonce });
    const oldKid = provider.activeKid;
    await expect(validate(oldToken)).resolves.toBeTruthy();

    const rotated = await provider.rotateKeys({ retainPrevious: true });
    const newToken = await provider.createIdToken({ nonce });
    expect(rotated.oldKid).toBe(oldKid);
    expect(rotated.newKid).not.toBe(oldKid);
    await expect(validate(oldToken)).resolves.toBeTruthy();
    await expect(validate(newToken)).resolves.toBeTruthy();

    await provider.rotateKeys({ retainPrevious: false });
    await rejects(oldToken);
    await expect(validate(await provider.createIdToken({ nonce }))).resolves.toBeTruthy();
  });

  it('menolak kode authorize yang dipakai dua kali', async () => {
    const state = randomUUID();
    const verifier = randomUUID();
    const challenge = createHash('sha256').update(verifier).digest('base64url');
    const authorize = new URL(provider.authorizationUrl);
    authorize.searchParams.set('response_type', 'code');
    authorize.searchParams.set('client_id', provider.clientId);
    authorize.searchParams.set('redirect_uri', 'http://localhost/callback');
    authorize.searchParams.set('scope', 'openid email profile');
    authorize.searchParams.set('state', state);
    authorize.searchParams.set('nonce', nonce);
    authorize.searchParams.set('code_challenge', challenge);
    authorize.searchParams.set('code_challenge_method', 'S256');
    const redirect = await fetch(authorize, { redirect: 'manual' });
    const code = new URL(redirect.headers.get('location') ?? '').searchParams.get('code') ?? '';
    const tokenBody = {
      grant_type: 'authorization_code',
      client_id: provider.clientId,
      client_secret: provider.clientSecret,
      redirect_uri: 'http://localhost/callback',
      code,
      code_verifier: verifier,
    };
    const first = await fetch(provider.tokenUrl, {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams(tokenBody),
    });
    expect(first.status).toBe(200);
    const second = await fetch(provider.tokenUrl, {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams(tokenBody),
    });
    expect(second.status).toBe(400);
  });
});
