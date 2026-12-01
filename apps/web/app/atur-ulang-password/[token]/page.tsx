import { ResetPasswordForm } from '@/components/auth/account-pages';

export const dynamic = 'force-dynamic';
export const metadata = { title: 'Atur ulang password', referrer: 'no-referrer' as const };

export default async function AturUlangPasswordPage({ params }: { params: Promise<{ token: string }> }) {
  return <ResetPasswordForm token={(await params).token} />;
}
