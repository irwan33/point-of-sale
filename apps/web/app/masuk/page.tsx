import { redirect } from 'next/navigation';

import { AccountLogin } from '@/components/auth/account-login';
import { centralApi } from '@/lib/central-api';

export const dynamic = 'force-dynamic';
export const metadata = { title: 'Masuk', referrer: 'same-origin' as const };

/** Langkah 1 login pemilik/manajer di domain pusat. Sesi pemilih yang masih berlaku langsung ke pemilihan usaha. */
export default async function MasukPage() {
  const picker = await centralApi<{ tenants: unknown[] }>('/auth/google/tenants');
  if (picker.data) redirect('/pilih-tenant');
  return <AccountLogin baseDomain={process.env.NEXT_PUBLIC_BASE_DOMAIN || 'domain-anda'} />;
}
