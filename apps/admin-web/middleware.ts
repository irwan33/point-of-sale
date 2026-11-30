import { resolveHost } from '@pos/shared';
import { NextResponse, type NextRequest } from 'next/server';

export function middleware(request: NextRequest): NextResponse {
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
    return new NextResponse('Halaman admin hanya tersedia di subdomain admin.', {
      status: 404,
      headers: { 'content-type': 'text/plain; charset=utf-8' },
    });
  }

  return NextResponse.next();
}

export const config = {
  matcher: ['/((?!_next/static|_next/image|favicon.ico).*)'],
};
