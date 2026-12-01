import { VerifyEmail } from '@/components/auth/account-pages';

export const dynamic = 'force-dynamic';
export const metadata = { title: 'Verifikasi email', referrer: 'no-referrer' as const };

export default async function VerifikasiEmailPage({ params }: { params: Promise<{ token: string }> }) {
  return <VerifyEmail token={(await params).token} />;
}
