import { parseHost } from '@pos/shared';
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

  const host = request.headers.get('x-forwarded-host') ?? request.headers.get('host') ?? '';
  if (!parseHost(host)) {
    return new NextResponse('Host tidak valid.', {
      status: 404,
      headers: { 'content-type': 'text/plain; charset=utf-8' },
    });
  }

  return NextResponse.next();
}

export const config = {
  matcher: ['/((?!_next/static|_next/image|favicon.ico).*)'],
};
