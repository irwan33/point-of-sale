import { resolveHost } from '@pos/shared';
import { NextResponse, type NextRequest } from 'next/server';

export function middleware(request: NextRequest): NextResponse {
  const baseDomain = (process.env.NEXT_PUBLIC_BASE_DOMAIN ?? '').trim();
  if (!baseDomain) {
    return NextResponse.next();
  }

  const adminSubdomain = (process.env.NEXT_PUBLIC_ADMIN_SUBDOMAIN ?? 'admin').trim();
  const host =
    request.headers.get('x-forwarded-host') ?? request.headers.get('host') ?? '';
  const resolved = resolveHost(host, baseDomain, adminSubdomain);

  if (resolved.kind === 'invalid') {
    return new NextResponse('Host tidak valid.', {
      status: 400,
      headers: { 'content-type': 'text/plain; charset=utf-8' },
    });
  }

  if (resolved.kind === 'tenant') {
    if (request.nextUrl.pathname === '/') {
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
