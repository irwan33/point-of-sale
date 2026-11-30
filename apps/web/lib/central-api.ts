import { cookies, headers } from 'next/headers';

/** Panggilan server ke API untuk halaman domain pusat, meneruskan cookie dan Host asli. */
export async function centralApi<T>(path: string): Promise<{ status: number; data: T | null }> {
  const apiBase = process.env.API_INTERNAL_URL ?? 'http://localhost:4000';
  const requestHeaders = await headers();
  const host = requestHeaders.get('x-forwarded-host') ?? requestHeaders.get('host') ?? '';
  const response = await fetch(`${apiBase}/api/v1${path}`, {
    headers: { cookie: (await cookies()).toString(), 'x-forwarded-host': host, accept: 'application/json' },
    cache: 'no-store',
  });
  if (!response.ok) return { status: response.status, data: null };
  const body = (await response.json()) as { data?: T };
  return { status: response.status, data: body.data ?? null };
}
