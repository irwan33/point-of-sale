import { headers } from 'next/headers';

import { LoginClient } from '@/components/auth/login-client';

export const dynamic = 'force-dynamic';

/** Pemilik/manajer diarahkan ke halaman masuk email di domain pusat. */
export default async function LoginPage() {
  const slug = (await headers()).get('x-tenant-slug');
  const centralLoginHref = slug ? new URL('/masuk', process.env.AUTH_CENTRAL_URL ?? 'http://localhost:3000').toString() : null;
  return <LoginClient centralLoginHref={centralLoginHref} />;
}
