'use client';

import { registerStartSchema } from '@pos/shared';
import { Button, Field, Input } from '@pos/ui';
import Link from 'next/link';
import { useState, type FormEvent } from 'react';

import { AUTH_LINK, AuthShell } from '@/components/auth/auth-shell';
import { ACCENT_BUTTON, CodeStep, errorText, postJson, useNoAutofill } from '@/components/auth/code-step';
import { PasswordInput } from '@/components/auth/password-input';

type FieldName = 'email' | 'password' | 'confirm';
type Errors = Partial<Record<FieldName | 'form', string>>;

/** Langkah 1 (email + password) dan 2 (kode) pendaftaran; Langkah 3 (paket) dan 4 (data usaha) di /daftar/usaha. */
export function RegisterAccount() {
  const [values, setValues] = useState<Record<FieldName, string>>({ email: '', password: '', confirm: '' });
  const [errors, setErrors] = useState<Errors>({});
  const noAutofillEmail = useNoAutofill();
  const [submitting, setSubmitting] = useState(false);
  const [sentTo, setSentTo] = useState<string | null>(null);
  const set = (name: FieldName) => (event: { target: { value: string } }) =>
    setValues((current) => ({ ...current, [name]: event.target.value }));

  async function onSubmit(event: FormEvent) {
    event.preventDefault();
    const parsed = registerStartSchema.safeParse({ email: values.email, password: values.password });
    // reverse: pesan pertama per kolom yang ditampilkan.
    const next: Errors = parsed.success
      ? {}
      : (Object.fromEntries(parsed.error.issues.reverse().map((issue) => [issue.path[0] as string, issue.message])) as Errors);
    if (values.confirm !== values.password) next.confirm = 'Konfirmasi password tidak sama.';
    setErrors(next);
    if (!parsed.success || next.confirm) return;
    setSubmitting(true);
    try {
      const result = await postJson('/api/v1/public/register/start', parsed.data);
      if (result.ok) {
        setSentTo(parsed.data.email);
      } else {
        const field = result.body.error?.details?.field;
        const message = errorText(result.status, result.body, 'Pendaftaran gagal. Coba lagi.');
        setErrors(field === 'email' || field === 'password' ? { [field]: message } : { form: message });
      }
    } catch {
      setErrors({ form: 'Tidak dapat menghubungi server. Coba lagi.' });
    }
    setSubmitting(false);
  }

  async function verify(code: string): Promise<string | null> {
    const result = await postJson('/api/v1/public/register/verify', { email: sentTo, code });
    const redirectUrl = result.body.data?.redirectUrl;
    if (result.ok && typeof redirectUrl === 'string') {
      window.location.assign(redirectUrl);
      return null;
    }
    return errorText(result.status, result.body, 'Kode salah, kedaluwarsa, atau sudah dipakai.');
  }

  const step = sentTo ? 2 : 1;
  const ready = values.email.trim() !== '' && values.password !== '' && values.confirm !== '';
  return (
    <AuthShell
      title="Daftar Akun"
      footer={
        <>
          Sudah punya akun?{' '}
          <Link href="/masuk" className={AUTH_LINK}>
            Masuk
          </Link>
        </>
      }
    >
      <p className="-mt-3 mb-5 text-center text-[12px] text-muted" data-testid="register-step" aria-current="step">
        Langkah {step} dari 4 · {step === 1 ? 'Email dan password' : 'Kode verifikasi'}
      </p>
      <form className="space-y-4" onSubmit={onSubmit} noValidate data-testid="register-account-form">
        <Field label="Email" error={errors.email}>
          <Input name="email" type="email" autoComplete="email" {...noAutofillEmail} className="h-12" value={values.email} onChange={set('email')} aria-invalid={Boolean(errors.email)} />
        </Field>
        <Field label="Password" error={errors.password}>
          <PasswordInput name="password" autoComplete="new-password" className="h-12" value={values.password} onChange={set('password')} aria-invalid={Boolean(errors.password)} />
        </Field>
        <Field label="Konfirmasi password" error={errors.confirm}>
          <PasswordInput name="confirm" autoComplete="new-password" className="h-12" value={values.confirm} onChange={set('confirm')} aria-invalid={Boolean(errors.confirm)} />
        </Field>
        <p className="text-[12px] text-muted">10-128 karakter. Hindari password yang umum.</p>
        {errors.form && (
          <p role="alert" data-testid="register-error" className="text-center text-[12px] text-out">
            {errors.form}
          </p>
        )}
        <Button type="submit" variant="dark" className={`h-12 w-full text-[16px] ${ACCENT_BUTTON}`} disabled={submitting || !ready} data-testid="register-account-submit">
          {submitting ? 'Memproses…' : 'Daftar'}
        </Button>
      </form>
      {sentTo && <CodeStep email={sentTo} purpose="REGISTER" submitLabel="Verifikasi" onSubmit={verify} onCancel={() => setSentTo(null)} />}
    </AuthShell>
  );
}
