import { resolveHost } from '@pos/shared';
import { NextResponse, type NextRequest } from 'next/server';

export async function middleware(request: NextRequest): Promise<NextResponse> {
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
      return NextResponse.redirect(new URL('/login', request.url));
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
