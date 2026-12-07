'use client';

import { forgotPasswordSchema, passwordSchema } from '@pos/shared';
import { Button, Field, Input } from '@pos/ui';
import Link from 'next/link';
import { useState, type FormEvent } from 'react';

import { AUTH_LINK, AuthShell } from '@/components/auth/auth-shell';
import { ACCENT_BUTTON, CodeStep, errorText, postJson } from '@/components/auth/code-step';
import { PasswordInput } from '@/components/auth/password-input';

/** Lupa atau atur password (juga akun manajer/pemilik baru): kode 6 digit ke email, lalu password baru. */
export function ForgotPasswordForm() {
  const [email, setEmail] = useState('');
  const [error, setError] = useState('');
  const [sentTo, setSentTo] = useState<string | null>(null);
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [passwordError, setPasswordError] = useState('');
  const [done, setDone] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  async function onSubmit(event: FormEvent) {
    event.preventDefault();
    const parsed = forgotPasswordSchema.safeParse({ email });
    if (!parsed.success) return setError(parsed.error.issues[0]?.message ?? 'Email tidak valid.');
    setError('');
    setSubmitting(true);
    try {
      const result = await postJson('/api/v1/auth/password/forgot', parsed.data);
      if (result.ok) setSentTo(parsed.data.email);
      else setError(errorText(result.status, result.body, 'Permintaan gagal. Coba lagi.'));
    } catch {
      setError('Tidak dapat menghubungi server. Coba lagi.');
    }
    setSubmitting(false);
  }

  async function reset(code: string): Promise<string | null> {
    const parsed = passwordSchema.safeParse(password);
    if (!parsed.success) {
      setPasswordError(parsed.error.issues[0]?.message ?? 'Password tidak valid.');
      return null;
    }
    if (confirm !== password) {
      setPasswordError('Konfirmasi password tidak sama.');
      return null;
    }
    setPasswordError('');
    const result = await postJson('/api/v1/auth/password/reset', { email: sentTo, code, password });
    if (result.ok) {
      setDone(true);
      return null;
    }
    if (result.body.error?.details?.field === 'password') {
      setPasswordError(result.body.error.message ?? 'Password tidak valid.');
      return null;
    }
    return errorText(result.status, result.body, 'Kode salah, kedaluwarsa, atau sudah dipakai.');
  }

  return (
    <AuthShell
      title="Atur password"
      footer={
        <Link href="/masuk" className={AUTH_LINK}>
          Kembali ke halaman masuk
        </Link>
      }
    >
      {done ? (
        <p role="status" data-testid="reset-done" className="text-center text-[13px] text-muted">
          Password tersimpan. Semua sesi lama sudah diakhiri; silakan masuk dengan password baru.
        </p>
      ) : (
        <form className="space-y-4" onSubmit={onSubmit} noValidate data-testid="forgot-form">
          <p className="text-center text-[13px] text-muted">
            Masukkan email akun Anda. Kami kirim kode 6 digit untuk mengatur password (juga untuk akun yang baru dibuat).
          </p>
          <Field label="Email" error={error || undefined}>
            <Input name="email" type="email" autoComplete="email" className="h-12" value={email} onChange={(event) => setEmail(event.target.value)} />
          </Field>
          <Button type="submit" variant="dark" className={`h-12 w-full text-[16px] ${ACCENT_BUTTON}`} disabled={submitting} data-testid="forgot-submit">
            {submitting ? 'Mengirim…' : 'Kirim kode'}
          </Button>
        </form>
      )}
      {sentTo && !done && (
        <CodeStep email={sentTo} purpose="RESET" submitLabel="Simpan password" onSubmit={reset} onCancel={() => setSentTo(null)}>
          <Field label="Password baru" hint="10-128 karakter. Hindari password yang umum." error={passwordError || undefined}>
            <PasswordInput name="password" autoComplete="new-password" value={password} onChange={(event) => setPassword(event.target.value)} />
          </Field>
          <Field label="Konfirmasi password baru">
            <PasswordInput name="confirm" autoComplete="new-password" value={confirm} onChange={(event) => setConfirm(event.target.value)} />
          </Field>
        </CodeStep>
      )}
    </AuthShell>
  );
}
