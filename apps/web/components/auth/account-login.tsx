'use client';

import { passwordLoginSchema } from '@pos/shared';
import { Button, Field, Input } from '@pos/ui';
import Link from 'next/link';
import { useState, type FormEvent } from 'react';

import { GoogleButton } from '@/components/auth/google-button';
import { LoginSteps } from '@/components/auth/login-steps';
import { PasswordInput } from '@/components/auth/password-input';

type Errors = Partial<Record<'identifier' | 'password' | 'form', string>>;

/** Halaman masuk pemilik/manajer: Google atau username/email + password, lalu pemilih usaha -> peran -> PIN. */
export function AccountLogin({ baseDomain }: { baseDomain: string }) {
  const [identifier, setIdentifier] = useState('');
  const [password, setPassword] = useState('');
  const [errors, setErrors] = useState<Errors>({});
  const [submitting, setSubmitting] = useState(false);

  async function onSubmit(event: FormEvent) {
    event.preventDefault();
    const parsed = passwordLoginSchema.safeParse({ identifier, password });
    if (!parsed.success) {
      setErrors(
        Object.fromEntries(parsed.error.issues.map((issue) => [issue.path[0] as string, issue.message])) as Errors,
      );
      return;
    }
    setErrors({});
    setSubmitting(true);
    try {
      const response = await fetch('/api/v1/auth/password/login', {
        method: 'POST',
        headers: { 'content-type': 'application/json', accept: 'application/json' },
        body: JSON.stringify(parsed.data),
      });
      const body = (await response.json().catch(() => ({}))) as { data?: { redirectUrl?: string }; error?: { message?: string } };
      if (response.ok && body.data?.redirectUrl) {
        window.location.assign(body.data.redirectUrl);
        return;
      }
      setPassword('');
      setErrors({
        form:
          response.status === 429
            ? 'Terlalu banyak percobaan. Tunggu sebentar, lalu coba lagi.'
            : (body.error?.message ?? 'Masuk gagal. Coba lagi.'),
      });
      setSubmitting(false);
    } catch {
      setErrors({ form: 'Tidak dapat menghubungi server. Coba lagi.' });
      setSubmitting(false);
    }
  }

  return (
    <main className="flex min-h-screen items-center justify-center bg-canvas p-4 sm:p-8">
      <div className="w-full max-w-md rounded-[22px] border border-[#ececea] bg-surface p-6 shadow-sm sm:p-8">
        <LoginSteps current="Akun" />
        <div className="mb-5 text-center">
          <h1 className="text-[21px] font-bold tracking-tight text-ink">Masuk ke dashboard</h1>
          <p className="mt-1 text-[12px] text-muted">Untuk pemilik dan manajer.</p>
        </div>

        <GoogleButton href="/api/v1/auth/google/start?mode=LOGIN" mode="continue" fullWidth />

        <div className="my-5 flex items-center gap-3 text-[11px] text-muted" role="separator">
          <span className="h-px flex-1 bg-line" />
          <span>Atau lanjutkan dengan username/email</span>
          <span className="h-px flex-1 bg-line" />
        </div>

        <form className="space-y-3" onSubmit={onSubmit} noValidate data-testid="password-login-form">
          <Field label="Username atau alamat email" error={errors.identifier}>
            <Input
              name="identifier"
              autoComplete="username"
              value={identifier}
              onChange={(event) => setIdentifier(event.target.value)}
              aria-invalid={Boolean(errors.identifier)}
            />
          </Field>
          <Field label="Password" error={errors.password}>
            <PasswordInput
              name="password"
              autoComplete="current-password"
              value={password}
              onChange={(event) => setPassword(event.target.value)}
              aria-invalid={Boolean(errors.password)}
            />
          </Field>
          <div className="flex justify-end">
            <Link href="/lupa-password" className="text-[11px] font-semibold text-ink underline-offset-2 hover:underline">
              Lupa password?
            </Link>
          </div>
          {errors.form && (
            <p role="alert" data-testid="login-error" className="text-center text-[11px] text-out">
              {errors.form}
            </p>
          )}
          <Button type="submit" variant="dark" className="w-full" disabled={submitting} data-testid="password-login-submit">
            {submitting ? 'Memeriksa…' : 'Masuk'}
          </Button>
        </form>

        <p className="mt-6 border-t border-[#ececea] pt-4 text-center text-[11px] text-muted" data-testid="staff-hint">
          Kasir dan staf dapur masuk dengan PIN di alamat usaha masing-masing, misalnya{' '}
          <span className="font-semibold text-ink">namausaha.{baseDomain}</span>.
        </p>
      </div>
    </main>
  );
}
