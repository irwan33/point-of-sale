import Link from 'next/link';
import { notFound } from 'next/navigation';

import { RegisterForm } from '@/components/auth/register-form';
import { centralApi } from '@/lib/central-api';
import { LEGAL_DOCUMENT_VERSION } from '@/lib/legal';
import { selfSignupEnabled } from '@/lib/self-signup';

export const dynamic = 'force-dynamic';
export const metadata = { title: 'Data usaha', referrer: 'same-origin' as const };

export default async function DaftarUsahaPage() {
  if (!selfSignupEnabled()) notFound();
  const draft = await centralApi<{ email: string }>('/public/register/draft');
  return (
    <main style={{ maxWidth: 520, margin: '48px auto', padding: '0 16px' }}>
      <h1>Data usaha</h1>
      {draft.data ? (
        <RegisterForm
          email={draft.data.email}
          baseDomain={process.env.NEXT_PUBLIC_BASE_DOMAIN ?? ''}
          consentVersion={LEGAL_DOCUMENT_VERSION}
          fakeCaptcha={process.env.FAKE_CAPTCHA === 'true'}
          turnstileSiteKey={process.env.TURNSTILE_SITE_KEY || undefined}
        />
      ) : (
        <div role="alert" data-testid="draft-missing">
          <p>Sesi pendaftaran kedaluwarsa atau sudah dipakai. Mulai lagi pendaftaran dengan Google.</p>
          <Link href="/daftar">Kembali ke pendaftaran</Link>
        </div>
      )}
    </main>
  );
}
