'use client';

import { forgotPasswordSchema, passwordSchema } from '@pos/shared';
import { Button, Field, Input } from '@pos/ui';
import { useState, type FormEvent, type ReactNode } from 'react';

import { CodeStep, errorText, postJson } from '@/components/auth/code-step';
import { PasswordInput } from '@/components/auth/password-input';

function Card({ title, children }: { title: string; children: ReactNode }) {
  return (
    <main className="flex min-h-screen items-center justify-center bg-canvas p-4 sm:p-8">
      <div className="w-full max-w-md rounded-[22px] border border-[#ececea] bg-surface p-6 shadow-sm sm:p-8">
        <h1 className="mb-4 text-center text-[21px] font-bold tracking-tight text-ink">{title}</h1>
        {children}
      </div>
    </main>
  );
}

const BACK = (
  <a href="/masuk" className="mt-4 block text-center text-[11px] font-semibold text-ink underline">
    Kembali ke halaman masuk
  </a>
);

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
    <Card title="Atur password">
      {done ? (
        <p role="status" data-testid="reset-done" className="text-center text-[12px] text-muted">
          Password tersimpan. Semua sesi lama sudah diakhiri; silakan masuk dengan password baru.
        </p>
      ) : sentTo ? (
        <CodeStep email={sentTo} purpose="RESET" submitLabel="Simpan password" onSubmit={reset}>
          <Field label="Password baru" hint="10-128 karakter. Hindari password yang umum." error={passwordError || undefined}>
            <PasswordInput name="password" autoComplete="new-password" value={password} onChange={(event) => setPassword(event.target.value)} />
          </Field>
          <Field label="Konfirmasi password baru">
            <PasswordInput name="confirm" autoComplete="new-password" value={confirm} onChange={(event) => setConfirm(event.target.value)} />
          </Field>
        </CodeStep>
      ) : (
        <form className="space-y-3" onSubmit={onSubmit} noValidate data-testid="forgot-form">
          <p className="text-center text-[12px] text-muted">
            Masukkan email akun Anda. Kami kirim kode 6 digit untuk mengatur password (juga untuk akun yang baru dibuat).
          </p>
          <Field label="Alamat email" error={error || undefined}>
            <Input name="email" type="email" autoComplete="email" value={email} onChange={(event) => setEmail(event.target.value)} />
          </Field>
          <Button type="submit" variant="dark" className="w-full" disabled={submitting} data-testid="forgot-submit">
            {submitting ? 'Mengirim…' : 'Kirim kode'}
          </Button>
        </form>
      )}
      {BACK}
    </Card>
  );
}
