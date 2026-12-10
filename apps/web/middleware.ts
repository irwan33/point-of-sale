import { parseHost, resolveHost } from '@pos/shared';
import { NextResponse, type NextRequest } from 'next/server';

const CENTRAL_PATHS = ['/daftar', '/masuk', '/pilih-tenant', '/undangan', '/lupa-password', '/atur-ulang-password', '/verifikasi-email'];
// Halaman yang memuat token di path: tanpa Referer dan tanpa skrip pihak ketiga.
const TOKEN_PATHS = ['/undangan/', '/atur-ulang-password/', '/verifikasi-email/'];

function isCentralPath(pathname: string): boolean {
  return CENTRAL_PATHS.some((path) => pathname === path || pathname.startsWith(`${path}/`));
}

function centralHost(): string | null {
  try {
    const url = new URL(process.env.AUTH_CENTRAL_URL ?? 'http://localhost:3000');
    return parseHost(url.host) ? url.host.toLowerCase() : null;
  } catch {
    return null;
  }
}

const notFoundResponse = () =>
  new NextResponse('Tidak ditemukan.', { status: 404, headers: { 'content-type': 'text/plain; charset=utf-8' } });

/**
 * Halaman undangan memuat token di path: tanpa Referer, tanpa cache, dan tanpa skrip pihak ketiga.
 * Halaman pusat lain memakai same-origin: Referer tidak keluar origin, tetapi POST form tetap membawa
 * Origin asli (no-referrer membuat Chrome mengirim `Origin: null` sehingga cek Origin select-tenant gagal).
 */
function centralResponse(pathname: string): NextResponse {
  const response = NextResponse.next();
  const invitation = TOKEN_PATHS.some((path) => pathname.startsWith(path));
  response.headers.set('referrer-policy', invitation ? 'no-referrer' : 'same-origin');
  response.headers.set('cache-control', 'no-store');
  // /undangan tanpa skrip pihak ketiga; hanya /daftar/usaha yang boleh memuat widget Cloudflare Turnstile.
  const turnstile = pathname === '/daftar/usaha';
  if (invitation || turnstile) {
    const devEval = process.env.NODE_ENV === 'production' ? '' : " 'unsafe-eval'";
    const cloudflare = turnstile ? ' https://challenges.cloudflare.com' : '';
    response.headers.set(
      'content-security-policy',
      `default-src 'self'; script-src 'self' 'unsafe-inline'${devEval}${cloudflare}; connect-src 'self'; img-src 'self' data:; style-src 'self' 'unsafe-inline'; frame-src ${turnstile ? cloudflare.trim() : "'none'"}; frame-ancestors 'none'; form-action 'self'; base-uri 'none'`,
    );
  }
  return response;
}

export async function middleware(request: NextRequest): Promise<NextResponse> {
  const pathname = request.nextUrl.pathname;
  const requestHost = (request.headers.get('x-forwarded-host') ?? request.headers.get('host') ?? '').toLowerCase();
  if (isCentralPath(pathname)) {
    // Halaman pendaftaran, pemilih tenant, dan undangan hanya ada di domain pusat (AUTH_CENTRAL_URL).
    if (!parseHost(requestHost) || requestHost !== centralHost()) return notFoundResponse();
    return centralResponse(pathname);
  }

  const baseDomain = (process.env.NEXT_PUBLIC_BASE_DOMAIN ?? '').trim();
  if (!baseDomain) {
    if (process.env.NODE_ENV === 'production') {
      return new NextResponse('Host tidak valid.', {
        status: 404,
        headers: { 'content-type': 'text/plain; charset=utf-8' },
      });
    }
    return NextResponse.next();
  }

  const adminSubdomain = (process.env.NEXT_PUBLIC_ADMIN_SUBDOMAIN ?? 'admin').trim();
  const host =
    request.headers.get('x-forwarded-host') ?? request.headers.get('host') ?? '';
  const resolved = resolveHost(host, baseDomain, adminSubdomain);

  if (resolved.kind === 'invalid') {
    return new NextResponse('Host tidak valid.', {
      status: 404,
      headers: { 'content-type': 'text/plain; charset=utf-8' },
    });
  }

  if (resolved.kind === 'tenant') {
    if (request.nextUrl.pathname === '/') {
      const apiBase = process.env.API_INTERNAL_URL ?? 'http://127.0.0.1:4000';
      const storeResponse = await fetch(`${apiBase}/api/v1/public/store`, {
        headers: { 'x-forwarded-host': host },
      });
      if (storeResponse.status === 404) {
        return new NextResponse('Tenant tidak ditemukan.', { status: 404 });
      }
      if (storeResponse.status === 403) {
        return new NextResponse('Tenant tidak aktif.', { status: 403 });
      }
      if (!storeResponse.ok) {
        return new NextResponse('Tenant tidak dapat diperiksa.', { status: 502 });
      }
      // Di belakang gateway, request.url berisi host:port internal Next; pakai host publik (sudah lolos resolveHost).
      const proto = request.headers.get('x-forwarded-proto') === 'https' ? 'https' : 'http';
      return NextResponse.redirect(new URL('/login', `${proto}://${host}`));
    }
    const headers = new Headers(request.headers);
    headers.set('x-tenant-slug', resolved.slug);
    return NextResponse.next({ request: { headers } });
  }

  return NextResponse.next();
}

export const config = {
  matcher: ['/((?!_next/static|_next/image|favicon.ico).*)'],
};
