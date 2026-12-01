'use client';

import { registerAccountSchema } from '@pos/shared';
import { Button, Field, Input } from '@pos/ui';
import Link from 'next/link';
import { useState, type FormEvent } from 'react';

import { GoogleButton } from '@/components/auth/google-button';
import { PasswordInput } from '@/components/auth/password-input';

type FieldName = 'username' | 'email' | 'password' | 'confirm';
type Errors = Partial<Record<FieldName | 'form', string>>;

/** Langkah 1 pendaftaran usaha: Google atau username + email + password; langkah 2 (data usaha + PIN) di /daftar/usaha. */
export function RegisterAccount() {
  const [values, setValues] = useState<Record<FieldName, string>>({ username: '', email: '', password: '', confirm: '' });
  const [errors, setErrors] = useState<Errors>({});
  const [submitting, setSubmitting] = useState(false);
  const set = (name: FieldName) => (event: { target: { value: string } }) =>
    setValues((current) => ({ ...current, [name]: event.target.value }));

  async function onSubmit(event: FormEvent) {
    event.preventDefault();
    const { confirm, ...account } = values;
    const parsed = registerAccountSchema.safeParse(account);
    // reverse: pesan pertama per kolom yang ditampilkan.
    const next: Errors = parsed.success
      ? {}
      : (Object.fromEntries(parsed.error.issues.reverse().map((issue) => [issue.path[0] as string, issue.message])) as Errors);
    if (confirm !== values.password) next.confirm = 'Konfirmasi password tidak sama.';
    setErrors(next);
    if (!parsed.success || next.confirm) return;
    setSubmitting(true);
    try {
      const response = await fetch('/api/v1/public/register/password', {
        method: 'POST',
        headers: { 'content-type': 'application/json', accept: 'application/json' },
        body: JSON.stringify(parsed.data),
      });
      const body = (await response.json().catch(() => ({}))) as {
        data?: { redirectUrl?: string };
        error?: { message?: string; details?: { field?: string } };
      };
      if (response.ok && body.data?.redirectUrl) {
        window.location.assign(body.data.redirectUrl);
        return;
      }
      const field = body.error?.details?.field;
      const message =
        response.status === 429
          ? 'Terlalu banyak percobaan. Tunggu sebentar, lalu coba lagi.'
          : (body.error?.message ?? 'Pendaftaran gagal. Coba lagi.');
      setErrors(field === 'username' || field === 'email' || field === 'password' ? { [field]: message } : { form: message });
    } catch {
      setErrors({ form: 'Tidak dapat menghubungi server. Coba lagi.' });
    }
    setSubmitting(false);
  }

  return (
    <main className="flex min-h-screen items-center justify-center bg-canvas p-4 sm:p-8">
      <div className="w-full max-w-md rounded-[22px] border border-[#ececea] bg-surface p-6 shadow-sm sm:p-8">
        <div className="mb-5 text-center">
          <p className="text-[11px] font-semibold text-muted">Langkah 1 dari 2</p>
          <h1 className="text-[21px] font-bold tracking-tight text-ink">Daftarkan usaha Anda</h1>
          <p className="mt-1 text-[12px] text-muted">Buat akun, lalu isi nama usaha dan PIN pemilik. Trial 14 hari tanpa kartu.</p>
        </div>

        <GoogleButton href="/api/v1/auth/google/start?mode=REGISTER" mode="signup" fullWidth />

        <div className="my-5 flex items-center gap-3 text-[11px] text-muted" role="separator">
          <span className="h-px flex-1 bg-line" />
          <span>Atau daftar dengan email</span>
          <span className="h-px flex-1 bg-line" />
        </div>

        <form className="space-y-3" onSubmit={onSubmit} noValidate data-testid="register-account-form">
          <Field label="Username" error={errors.username}>
            <Input name="username" autoComplete="username" value={values.username} onChange={set('username')} aria-invalid={Boolean(errors.username)} />
          </Field>
          <Field label="Email" error={errors.email}>
            <Input name="email" type="email" autoComplete="email" value={values.email} onChange={set('email')} aria-invalid={Boolean(errors.email)} />
          </Field>
          <Field label="Password" error={errors.password}>
            <PasswordInput name="password" autoComplete="new-password" value={values.password} onChange={set('password')} aria-invalid={Boolean(errors.password)} />
          </Field>
          <Field label="Konfirmasi password" error={errors.confirm}>
            <PasswordInput name="confirm" autoComplete="new-password" value={values.confirm} onChange={set('confirm')} aria-invalid={Boolean(errors.confirm)} />
          </Field>
          <p className="text-[11px] text-muted">Minimal 10 karakter, berisi huruf dan angka.</p>
          {errors.form && (
            <p role="alert" data-testid="register-error" className="text-center text-[11px] text-out">
              {errors.form}
            </p>
          )}
          <Button type="submit" variant="dark" className="w-full" disabled={submitting} data-testid="register-account-submit">
            {submitting ? 'Memproses…' : 'Lanjut ke data usaha'}
          </Button>
        </form>

        <p className="mt-6 border-t border-[#ececea] pt-4 text-center text-[11px] text-muted">
          Sudah punya akun?{' '}
          <Link href="/masuk" className="font-semibold text-ink underline-offset-2 hover:underline">
            Masuk
          </Link>
        </p>
      </div>
    </main>
  );
}
