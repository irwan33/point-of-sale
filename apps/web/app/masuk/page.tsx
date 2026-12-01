import { redirect } from 'next/navigation';

import { GoogleButton } from '@/components/auth/google-button';
import { LoginSteps } from '@/components/auth/login-steps';
import { centralApi } from '@/lib/central-api';

export const dynamic = 'force-dynamic';
export const metadata = { title: 'Masuk', referrer: 'same-origin' as const };

/** Langkah 1 login pemilik/manajer di domain pusat. Sesi pemilih yang masih berlaku langsung ke pemilihan usaha. */
export default async function MasukPage() {
  const picker = await centralApi<{ tenants: unknown[] }>('/auth/google/tenants');
  if (picker.data) redirect('/pilih-tenant');
  const baseDomain = process.env.NEXT_PUBLIC_BASE_DOMAIN || 'domain-anda';
  return (
    <main className="flex min-h-screen items-center justify-center bg-canvas p-4 sm:p-8">
      <div className="w-full max-w-md rounded-[22px] border border-[#ececea] bg-surface p-6 text-center shadow-sm sm:p-8">
        <LoginSteps current="Google" />
        <h1 className="text-[21px] font-bold tracking-tight text-ink">Masuk ke dashboard</h1>
        <p className="mb-5 mt-1 text-[12px] text-muted">
          Untuk pemilik dan manajer. Setelah masuk dengan Google, pilih usaha, peran, lalu masukkan PIN.
        </p>
        <GoogleButton href="/api/v1/auth/google/start?mode=LOGIN" />
        <p className="mt-6 border-t border-[#ececea] pt-4 text-[11px] text-muted" data-testid="staff-hint">
          Kasir dan staf dapur masuk dengan PIN di alamat usaha masing-masing, misalnya{' '}
          <span className="font-semibold text-ink">namausaha.{baseDomain}</span>.
        </p>
      </div>
    </main>
  );
}
