import { headers } from 'next/headers';

import { LoginClient } from '@/components/auth/login-client';

export const dynamic = 'force-dynamic';

/** Tombol Google memulai OAuth di domain pusat dengan tenant dari Host (header middleware). */
export default async function LoginPage() {
  const slug = (await headers()).get('x-tenant-slug');
  const googleHref = slug
    ? new URL(
        `/api/v1/auth/google/start?mode=LOGIN&tenant=${encodeURIComponent(slug)}`,
        process.env.AUTH_CENTRAL_URL ?? 'http://localhost:3000',
      ).toString()
    : null;
  return <LoginClient googleHref={googleHref} />;
}
