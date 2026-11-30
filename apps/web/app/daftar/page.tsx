import { notFound } from 'next/navigation';

import { GoogleButton } from '@/components/auth/google-button';
import { selfSignupEnabled } from '@/lib/self-signup';

export const dynamic = 'force-dynamic';

export default function DaftarPage() {
  if (!selfSignupEnabled()) notFound();
  return (
    <main style={{ maxWidth: 480, margin: '64px auto', padding: '0 16px' }}>
      <h1>Daftarkan usaha Anda</h1>
      <p>Masuk dengan akun Google untuk membuat usaha baru. Anda akan mengisi nama usaha dan PIN setelahnya.</p>
      <GoogleButton href="/api/v1/auth/google/start?mode=REGISTER" mode="signup" />
    </main>
  );
}
