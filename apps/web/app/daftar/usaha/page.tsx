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
    <main className="flex min-h-screen items-center justify-center bg-canvas p-4 sm:p-8">
      <div className="w-full max-w-md rounded-[22px] border border-[#ececea] bg-surface p-6 shadow-sm sm:p-8">
      <div className="mb-5 text-center">
        <p className="text-[11px] font-semibold text-muted">Langkah 2 dari 2</p>
        <h1 className="text-[21px] font-bold tracking-tight text-ink">Data usaha</h1>
        <p className="mt-1 text-[12px] text-muted">Nama usaha, alamat dashboard, dan PIN pemilik.</p>
      </div>
      {draft.data ? (
        <RegisterForm
          email={draft.data.email}
          baseDomain={process.env.NEXT_PUBLIC_BASE_DOMAIN ?? ''}
          consentVersion={LEGAL_DOCUMENT_VERSION}
          fakeCaptcha={process.env.FAKE_CAPTCHA === 'true'}
          turnstileSiteKey={process.env.TURNSTILE_SITE_KEY || undefined}
        />
      ) : (
        <div role="alert" data-testid="draft-missing" className="text-center text-[12px] text-muted">
          <p>Sesi pendaftaran kedaluwarsa atau sudah dipakai. Mulai lagi pendaftaran.</p>
          <Link href="/daftar" className="font-semibold text-ink underline">Kembali ke pendaftaran</Link>
        </div>
      )}
      </div>
    </main>
  );
}
