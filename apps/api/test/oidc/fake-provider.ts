import { createHash, createHmac, generateKeyPairSync, randomUUID, type KeyObject } from 'node:crypto';
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';

import { exportJWK, SignJWT } from 'jose';

type SigningMode =
  | 'valid'
  | 'wrong-signature'
  | 'unknown-kid'
  | 'alg-none'
  | 'hs256-public-key';

export type IdTokenOverrides = {
  sub?: string | null;
  email?: string | null;
  emailVerified?: boolean;
  aud?: string | string[];
  azp?: string | null;
  iss?: string;
  iat?: number | null;
  exp?: number | null;
  nonce?: string | null;
  kid?: string;
  signing?: SigningMode;
};

type FakeKey = {
  kid: string;
  privateKey: KeyObject;
  publicKey: KeyObject;
  publicPem: string;
  jwk: Record<string, unknown>;
};

type AuthorizationCode = {
  clientId: string;
  redirectUri: string;
  nonce: string | null;
  codeChallenge: string;
  expiresAt: number;
  used: boolean;
};

export type FakeOidcOptions = {
  clientId?: string;
  clientSecret?: string;
  allowedRedirectUris?: string[];
  port?: number;
};

export type AuthorizeOverrides = { state?: string; error?: string; extraParams?: Record<string, string> };

function base64url(value: string): string {
  return Buffer.from(value).toString('base64url');
}

function toPem(key: KeyObject): string {
  return key.export({ format: 'pem', type: 'spki' }).toString();
}

async function createKey(): Promise<FakeKey> {
  const kid = `fake-kid-${randomUUID()}`;
  const { publicKey, privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
  const jwk = await exportJWK(publicKey);
  return {
    kid,
    privateKey,
    publicKey,
    publicPem: toPem(publicKey),
    jwk: { ...jwk, kid, alg: 'RS256', use: 'sig' },
  };
}

export class FakeOidcProvider {
  readonly clientId: string;
  readonly clientSecret: string;
  readonly allowedRedirectUris: Set<string>;
  private server: Server | null = null;
  private issuerUrl = '';
  private keys: FakeKey[] = [];
  private activeKey: FakeKey | null = null;
  private codes = new Map<string, AuthorizationCode>();
  private claims: IdTokenOverrides = {};
  private tokenOverrides: IdTokenOverrides = {};
  private issuedIdToken = '';
  private authorizeOverrides: AuthorizeOverrides = {};
  private readonly port: number;

  constructor(options: FakeOidcOptions = {}) {
    this.clientId = options.clientId ?? 'fake-client';
    this.clientSecret = options.clientSecret ?? 'fake-secret';
    this.port = options.port ?? 0;
    this.allowedRedirectUris = new Set(
      options.allowedRedirectUris ?? ['http://localhost/callback'],
    );
  }

  static async start(options: FakeOidcOptions = {}): Promise<FakeOidcProvider> {
    const provider = new FakeOidcProvider(options);
    await provider.startServer();
    return provider;
  }

  get issuer(): string {
    return this.issuerUrl;
  }

  get jwksUrl(): string {
    return `${this.issuerUrl}/jwks`;
  }

  get authorizationUrl(): string {
    return `${this.issuerUrl}/authorize`;
  }

  get tokenUrl(): string {
    return `${this.issuerUrl}/token`;
  }

  get activeKid(): string {
    if (!this.activeKey) throw new Error('Provider belum berjalan.');
    return this.activeKey.kid;
  }

  get lastIssuedIdToken(): string {
    return this.issuedIdToken;
  }

  setTokenOverrides(claims: IdTokenOverrides): void {
    this.tokenOverrides = claims;
  }

  setAuthorizeOverrides(overrides: AuthorizeOverrides): void {
    this.authorizeOverrides = overrides;
  }

  setClaims(claims: IdTokenOverrides): void {
    this.claims = { ...this.claims, ...claims };
  }

  async rotateKeys(options: { retainPrevious?: boolean } = {}): Promise<{ oldKid: string; newKid: string }> {
    const oldKid = this.activeKid;
    const next = await createKey();
    this.keys = options.retainPrevious === false ? [next] : [next, ...this.keys];
    this.activeKey = next;
    return { oldKid, newKid: next.kid };
  }

  async stop(): Promise<void> {
    const server = this.server;
    this.server = null;
    if (!server) return;
    server.closeAllConnections();
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }

  async createIdToken(overrides: IdTokenOverrides = {}): Promise<string> {
    if (!this.activeKey) throw new Error('Provider belum berjalan.');
    const claims = { ...this.claims, ...overrides };
    const now = Math.floor(Date.now() / 1000);
    const kid = claims.kid ?? this.activeKey.kid;
    const key = this.keys.find((candidate) => candidate.kid === kid) ?? this.activeKey;
    const payload = {
      iss: claims.iss ?? this.issuerUrl,
      aud: claims.aud ?? this.clientId,
      ...(claims.sub === null ? {} : { sub: claims.sub ?? 'fake-sub' }),
      ...(claims.email === null ? {} : { email: claims.email ?? 'owner@example.com' }),
      email_verified: claims.emailVerified ?? true,
      ...(claims.iat === null ? {} : { iat: claims.iat ?? now }),
      ...(claims.exp === null ? {} : { exp: claims.exp ?? now + 300 }),
      ...(claims.nonce === null ? {} : { nonce: claims.nonce ?? 'fake-nonce' }),
      ...(claims.azp === undefined || claims.azp === null ? {} : { azp: claims.azp }),
    };
    const header = { alg: 'RS256', typ: 'JWT', kid };
    const signing = claims.signing ?? 'valid';

    if (signing === 'alg-none') {
      return `${base64url(JSON.stringify({ ...header, alg: 'none' }))}.${base64url(JSON.stringify(payload))}.`;
    }

    if (signing === 'hs256-public-key') {
      const unsigned = `${base64url(JSON.stringify({ ...header, alg: 'HS256' }))}.${base64url(JSON.stringify(payload))}`;
      const signature = createHmac('sha256', key.publicPem).update(unsigned).digest('base64url');
      return `${unsigned}.${signature}`;
    }

    const token = await new SignJWT(payload)
      .setProtectedHeader(
        signing === 'unknown-kid' ? { ...header, kid: claims.kid ?? `unknown-${randomUUID()}` } : header,
      )
      .sign(key.privateKey);

    if (signing !== 'wrong-signature') return token;
    const [encodedHeader, encodedPayload, signature] = token.split('.');
    if (!signature) return token;
    const replacement = signature[0] === 'A' ? 'B' : 'A';
    return `${encodedHeader}.${encodedPayload}.${replacement}${signature.slice(1)}`;
  }

  private async startServer(): Promise<void> {
    this.activeKey = await createKey();
    this.keys = [this.activeKey];
    this.server = createServer((request, response) => {
      void this.handle(request, response);
    });
    await new Promise<void>((resolve) => {
      this.server?.listen(this.port, '127.0.0.1', () => resolve());
    });
    const address = this.server.address() as AddressInfo;
    this.issuerUrl = `http://127.0.0.1:${address.port}`;
  }

  private async handle(request: IncomingMessage, response: ServerResponse): Promise<void> {
    const url = new URL(request.url ?? '/', this.issuerUrl);
    if (url.pathname === '/.well-known/openid-configuration' && request.method === 'GET') {
      this.json(response, {
        issuer: this.issuerUrl,
        authorization_endpoint: this.authorizationUrl,
        token_endpoint: this.tokenUrl,
        jwks_uri: this.jwksUrl,
        response_types_supported: ['code'],
        subject_types_supported: ['public'],
        id_token_signing_alg_values_supported: ['RS256'],
        code_challenge_methods_supported: ['S256'],
        token_endpoint_auth_methods_supported: ['client_secret_basic', 'client_secret_post'],
        scopes_supported: ['openid', 'email', 'profile'],
      });
      return;
    }

    if (url.pathname === '/jwks' && request.method === 'GET') {
      this.json(response, { keys: this.keys.map((key) => key.jwk) });
      return;
    }

    if (url.pathname === '/authorize' && request.method === 'GET') {
      this.authorize(url, response);
      return;
    }

    if (url.pathname === '/token' && request.method === 'POST') {
      await this.issueToken(request, response);
      return;
    }

    this.json(response, { error: 'not_found' }, 404);
  }

  private authorize(url: URL, response: ServerResponse): void {
    const redirectUri = url.searchParams.get('redirect_uri');
    const state = url.searchParams.get('state');
    const nonce = url.searchParams.get('nonce');
    const codeChallenge = url.searchParams.get('code_challenge');
    const method = url.searchParams.get('code_challenge_method');
    if (
      url.searchParams.get('response_type') !== 'code' ||
      url.searchParams.get('client_id') !== this.clientId ||
      !redirectUri ||
      !this.allowedRedirectUris.has(redirectUri) ||
      !codeChallenge ||
      method !== 'S256' ||
      !state
    ) {
      this.json(response, { error: 'invalid_request' }, 400);
      return;
    }

    const code = randomUUID();
    this.codes.set(code, {
      clientId: this.clientId,
      redirectUri,
      nonce,
      codeChallenge,
      expiresAt: Date.now() + 60_000,
      used: false,
    });
    const target = new URL(redirectUri);
    if (this.authorizeOverrides.error) {
      target.searchParams.set('error', this.authorizeOverrides.error);
    } else {
      target.searchParams.set('code', code);
    }
    target.searchParams.set('state', this.authorizeOverrides.state ?? state);
    for (const [key, value] of Object.entries(this.authorizeOverrides.extraParams ?? {})) {
      target.searchParams.set(key, value);
    }
    response.writeHead(302, { location: target.toString(), 'cache-control': 'no-store' });
    response.end();
  }

  private async issueToken(request: IncomingMessage, response: ServerResponse): Promise<void> {
    const body = await readBody(request);
    const params = new URLSearchParams(body);
    const authorization = request.headers.authorization;
    if (authorization?.startsWith('Basic ')) {
      const decoded = Buffer.from(authorization.slice(6), 'base64').toString('utf8');
      const [rawClientId, rawClientSecret] = decoded.split(':');
      const clientId = rawClientId ? decodeURIComponent(rawClientId) : undefined;
      const clientSecret = rawClientSecret ? decodeURIComponent(rawClientSecret) : undefined;
      if (clientId && clientSecret) {
        params.set('client_id', clientId);
        params.set('client_secret', clientSecret);
      }
    }

    const code = params.get('code');
    const record = code ? this.codes.get(code) : undefined;
    if (
      params.get('grant_type') !== 'authorization_code' ||
      params.get('client_id') !== this.clientId ||
      params.get('client_secret') !== this.clientSecret ||
      !code ||
      !record ||
      record.used ||
      record.expiresAt <= Date.now() ||
      params.get('redirect_uri') !== record.redirectUri
    ) {
      this.json(response, { error: 'invalid_grant' }, 400);
      return;
    }

    const verifier = params.get('code_verifier') ?? '';
    const expectedChallenge = createHash('sha256').update(verifier).digest('base64url');
    if (expectedChallenge !== record.codeChallenge) {
      this.json(response, { error: 'invalid_grant' }, 400);
      return;
    }

    record.used = true;
    const idToken = await this.createIdToken({
      nonce: record.nonce,
      aud: record.clientId,
      ...this.tokenOverrides,
    });
    this.issuedIdToken = idToken;
    this.json(response, {
      access_token: 'fake-access-token',
      token_type: 'Bearer',
      expires_in: 3600,
      id_token: idToken,
    });
  }

  private json(response: ServerResponse, value: unknown, status = 200): void {
    response.writeHead(status, { 'content-type': 'application/json', 'cache-control': 'no-store' });
    response.end(JSON.stringify(value));
  }
}

async function readBody(request: IncomingMessage): Promise<string> {
  const chunks: Buffer[] = [];
  for await (const chunk of request) chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
  return Buffer.concat(chunks).toString('utf8');
}
