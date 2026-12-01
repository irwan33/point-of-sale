import { notFound } from 'next/navigation';

import { RegisterAccount } from '@/components/auth/register-account';
import { selfSignupEnabled } from '@/lib/self-signup';

export const dynamic = 'force-dynamic';
export const metadata = { title: 'Daftar', referrer: 'same-origin' as const };

export default function DaftarPage() {
  if (!selfSignupEnabled()) notFound();
  return <RegisterAccount />;
}
