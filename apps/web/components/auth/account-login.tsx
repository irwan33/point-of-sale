'use client';

import { passwordLoginSchema } from '@pos/shared';
import { Button, Field, Input } from '@pos/ui';
import Link from 'next/link';
import { useState, type FormEvent } from 'react';

import { AUTH_LINK, AuthShell } from '@/components/auth/auth-shell';
import { ACCENT_BUTTON, CodeStep, errorText, postJson, useNoAutofill } from '@/components/auth/code-step';
import { LoginSteps } from '@/components/auth/login-steps';
import { PasswordInput } from '@/components/auth/password-input';

type Errors = Partial<Record<'identifier' | 'password' | 'form', string>>;

/**
 * Masuk pemilik/manajer: email + password -> kode 6 digit ke email -> pemilih usaha -> peran -> PIN.
 * Username akun lama (tanpa "@") tetap memakai jalur lama tanpa kode.
 */
export function AccountLogin({ baseDomain }: { baseDomain: string }) {
  const [identifier, setIdentifier] = useState('');
  const noAutofillEmail = useNoAutofill();
  const noAutofillPassword = useNoAutofill();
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
    <AuthShell
      title="Masuk"
      footer={
        <>
          Belum punya akun?{' '}
          <Link href="/daftar" className={AUTH_LINK}>
            Daftar
          </Link>
        </>
      }
    >
      <LoginSteps current="Akun" />
      <form className="space-y-4" onSubmit={onSubmit} noValidate data-testid="password-login-form">
        <Field label="Email" hint="Akun lama tanpa email: isi username." error={errors.identifier}>
          <Input
            name="identifier"
            type="email"
            autoComplete="email"
            {...noAutofillEmail}
            className="h-12"
            value={identifier}
            onChange={(event) => setIdentifier(event.target.value)}
            aria-invalid={Boolean(errors.identifier)}
          />
        </Field>
        <Field label="Password" error={errors.password}>
          <PasswordInput
            name="password"
            autoComplete="current-password"
            {...noAutofillPassword}
            className="h-12"
            value={password}
            onChange={(event) => setPassword(event.target.value)}
            aria-invalid={Boolean(errors.password)}
          />
        </Field>
        <div className="flex justify-end">
          <Link href="/lupa-password" className={`text-[12px] ${AUTH_LINK}`}>
            Lupa password?
          </Link>
        </div>
        {errors.form && (
          <p role="alert" data-testid="login-error" className="text-center text-[12px] text-out">
            {errors.form}
          </p>
        )}
        <Button type="submit" variant="dark" className={`h-12 w-full text-[16px] ${ACCENT_BUTTON}`} disabled={submitting} data-testid="password-login-submit">
          {submitting ? 'Memeriksa…' : 'Lanjut'}
        </Button>
      </form>
      {sentTo && <CodeStep email={sentTo} purpose="LOGIN" submitLabel="Verifikasi" onSubmit={verify} onCancel={() => setSentTo(null)} />}
      <p className="mt-6 border-t border-line pt-4 text-center text-[12px] text-muted" data-testid="staff-hint">
        Kasir dan staf dapur masuk dengan PIN di alamat usaha masing-masing, misalnya{' '}
        <span className="font-semibold text-ink">namausaha.{baseDomain}</span>.
      </p>
    </AuthShell>
  );
}
