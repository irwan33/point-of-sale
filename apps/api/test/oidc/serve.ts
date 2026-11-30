/**
 * Penyedia OIDC palsu untuk E2E Playwright (bukan bagian build produksi; hanya di test/).
 * Port penyedia FAKE_OIDC_PORT, port kontrol FAKE_OIDC_CONTROL_PORT:
 * POST /control {claims?, tokenOverrides?, authorize?} mengganti klaim login berikutnya.
 */
import { createServer } from 'node:http';

import { FakeOidcProvider } from './fake-provider';

const port = Number(process.env.FAKE_OIDC_PORT ?? 3940);
const controlPort = Number(process.env.FAKE_OIDC_CONTROL_PORT ?? 3941);
const redirectUri = process.env.GOOGLE_REDIRECT_URI ?? 'http://localhost:3900/api/v1/auth/google/callback';

const provider = await FakeOidcProvider.start({
  clientId: 'fake-client',
  clientSecret: 'fake-secret',
  allowedRedirectUris: [redirectUri],
  port,
});

createServer((request, response) => {
  if (request.method !== 'POST' || request.url !== '/control') {
    response.writeHead(404).end();
    return;
  }
  let body = '';
  request.on('data', (chunk) => (body += chunk));
  request.on('end', () => {
    const input = JSON.parse(body || '{}') as {
      claims?: Parameters<FakeOidcProvider['setClaims']>[0];
      tokenOverrides?: Parameters<FakeOidcProvider['setTokenOverrides']>[0];
      authorize?: Parameters<FakeOidcProvider['setAuthorizeOverrides']>[0];
    };
    if (input.claims) provider.setClaims(input.claims);
    provider.setTokenOverrides(input.tokenOverrides ?? {});
    provider.setAuthorizeOverrides(input.authorize ?? {});
    response.writeHead(204).end();
  });
}).listen(controlPort, '127.0.0.1');

process.stdout.write(`Penyedia OIDC palsu di ${provider.issuer}, kontrol di 127.0.0.1:${controlPort}\n`);
for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.on(signal, () => void provider.stop().then(() => process.exit(0)));
}
