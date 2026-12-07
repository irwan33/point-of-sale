'use client';

import { passwordLoginSchema } from '@pos/shared';
import { Button, Field, Input } from '@pos/ui';
import Link from 'next/link';
import { useState, type FormEvent } from 'react';

import { CodeStep, errorText, postJson } from '@/components/auth/code-step';
import { LoginSteps } from '@/components/auth/login-steps';
import { PasswordInput } from '@/components/auth/password-input';

type Errors = Partial<Record<'identifier' | 'password' | 'form', string>>;

/**
 * Masuk pemilik/manajer: email + password -> kode 6 digit ke email -> pemilih usaha -> peran -> PIN.
 * Username akun lama (tanpa "@") tetap memakai jalur lama tanpa kode.
 */
export function AccountLogin({ baseDomain }: { baseDomain: string }) {
  const [identifier, setIdentifier] = useState('');
  const [password, setPassword] = useState('');
  const [errors, setErrors] = useState<Errors>({});
  const [submitting, setSubmitting] = useState(false);
  const [sentTo, setSentTo] = useState<string | null>(null);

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
      const email = parsed.data.identifier.toLowerCase();
      const result = email.includes('@')
        ? await postJson('/api/v1/auth/login', { email, password: parsed.data.password })
        : await postJson('/api/v1/auth/password/login', parsed.data);
      const redirectUrl = result.body.data?.redirectUrl;
      if (result.ok && typeof redirectUrl === 'string') {
        window.location.assign(redirectUrl);
        return;
      }
      if (result.ok) {
        setSentTo(email);
      } else {
        setPassword('');
        setErrors({ form: errorText(result.status, result.body, 'Masuk gagal. Coba lagi.') });
      }
    } catch {
      setErrors({ form: 'Tidak dapat menghubungi server. Coba lagi.' });
    }
    setSubmitting(false);
  }

  async function verify(code: string): Promise<string | null> {
    const result = await postJson('/api/v1/auth/login/verify', { email: sentTo, code });
    const redirectUrl = result.body.data?.redirectUrl;
    if (result.ok && typeof redirectUrl === 'string') {
      window.location.assign(redirectUrl);
      return null;
    }
    return errorText(result.status, result.body, 'Kode salah, kedaluwarsa, atau sudah dipakai.');
  }

  return (
    <main className="flex min-h-screen items-center justify-center bg-canvas p-4 sm:p-8">
      <div className="w-full max-w-md rounded-[22px] border border-[#ececea] bg-surface p-6 shadow-sm sm:p-8">
        <LoginSteps current="Akun" />
        <div className="mb-5 text-center">
          <h1 className="text-[21px] font-bold tracking-tight text-ink">Masuk ke dashboard</h1>
          <p className="mt-1 text-[12px] text-muted">Untuk pemilik dan manajer.</p>
        </div>



        {sentTo ? (
          <CodeStep email={sentTo} purpose="LOGIN" submitLabel="Masuk" onSubmit={verify} />
        ) : (
        <form className="space-y-3" onSubmit={onSubmit} noValidate data-testid="password-login-form">
          <Field label="Email" hint="Akun lama tanpa email: isi username." error={errors.identifier}>
            <Input
              name="identifier"
              type="email"
              autoComplete="email"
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
            {submitting ? 'Memeriksa…' : 'Lanjut'}
          </Button>
        </form>
        )}

        <p className="mt-6 border-t border-[#ececea] pt-4 text-center text-[11px] text-muted" data-testid="staff-hint">
          Kasir dan staf dapur masuk dengan PIN di alamat usaha masing-masing, misalnya{' '}
          <span className="font-semibold text-ink">namausaha.{baseDomain}</span>.
        </p>
      </div>
    </main>
  );
}
