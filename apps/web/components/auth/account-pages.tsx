'use client';

import { forgotPasswordSchema, passwordSchema } from '@pos/shared';
import { Button, Field, Input } from '@pos/ui';
import { useState, type FormEvent, type ReactNode } from 'react';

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

async function postJson(url: string, body: unknown) {
  const response = await fetch(url, {
    method: 'POST',
    headers: { 'content-type': 'application/json', accept: 'application/json' },
    body: JSON.stringify(body),
  });
  const json = (await response.json().catch(() => ({}))) as { error?: { message?: string } };
  return { ok: response.ok, status: response.status, message: json.error?.message };
}

const BACK = (
  <a href="/masuk" className="mt-4 block text-center text-[11px] font-semibold text-ink underline">
    Kembali ke halaman masuk
  </a>
);

export function ForgotPasswordForm() {
  const [email, setEmail] = useState('');
  const [error, setError] = useState('');
  const [sent, setSent] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  async function onSubmit(event: FormEvent) {
    event.preventDefault();
    const parsed = forgotPasswordSchema.safeParse({ email });
    if (!parsed.success) return setError(parsed.error.issues[0]?.message ?? 'Email tidak valid.');
    setError('');
    setSubmitting(true);
    try {
      const result = await postJson('/api/v1/auth/password/forgot', parsed.data);
      if (result.ok) setSent(true);
      else setError(result.message ?? 'Permintaan gagal. Coba lagi.');
    } catch {
      setError('Tidak dapat menghubungi server. Coba lagi.');
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <Card title="Lupa password">
      {sent ? (
        <p role="status" data-testid="forgot-sent" className="text-center text-[12px] text-muted">
          Jika email itu terdaftar dengan password, tautan atur ulang sudah dikirim. Tautan berlaku 30 menit.
        </p>
      ) : (
        <form className="space-y-3" onSubmit={onSubmit} noValidate>
          <p className="text-center text-[12px] text-muted">Masukkan email akun Anda. Kami kirim tautan untuk mengatur ulang password.</p>
          <Field label="Alamat email" error={error}>
            <Input name="email" type="email" autoComplete="email" value={email} onChange={(event) => setEmail(event.target.value)} />
          </Field>
          <Button type="submit" variant="dark" className="w-full" disabled={submitting}>
            {submitting ? 'Mengirim…' : 'Kirim tautan'}
          </Button>
        </form>
      )}
      {BACK}
    </Card>
  );
}

export function ResetPasswordForm({ token }: { token: string }) {
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [error, setError] = useState('');
  const [done, setDone] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  async function onSubmit(event: FormEvent) {
    event.preventDefault();
    const parsed = passwordSchema.safeParse(password);
    if (!parsed.success) return setError(parsed.error.issues[0]?.message ?? 'Password tidak valid.');
    if (password !== confirm) return setError('Konfirmasi password tidak sama.');
    setError('');
    setSubmitting(true);
    try {
      const result = await postJson('/api/v1/auth/password/reset', { token, password });
      if (result.ok) setDone(true);
      else setError(result.message ?? 'Atur ulang gagal. Coba lagi.');
    } catch {
      setError('Tidak dapat menghubungi server. Coba lagi.');
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <Card title="Atur ulang password">
      {done ? (
        <p role="status" data-testid="reset-done" className="text-center text-[12px] text-muted">
          Password berhasil diganti. Sesi dashboard lama sudah diakhiri; masuk lagi dengan password baru.
        </p>
      ) : (
        <form className="space-y-3" onSubmit={onSubmit} noValidate>
          <Field label="Password baru" hint="Minimal 10 karakter, memuat huruf dan angka." error={error}>
            <PasswordInput name="password" autoComplete="new-password" value={password} onChange={(event) => setPassword(event.target.value)} />
          </Field>
          <Field label="Konfirmasi password baru">
            <PasswordInput name="confirm" autoComplete="new-password" value={confirm} onChange={(event) => setConfirm(event.target.value)} />
          </Field>
          <Button type="submit" variant="dark" className="w-full" disabled={submitting}>
            {submitting ? 'Menyimpan…' : 'Simpan password'}
          </Button>
        </form>
      )}
      {BACK}
    </Card>
  );
}

/** Verifikasi dijalankan lewat tombol (POST), bukan saat halaman dibuka, agar pemindai tautan email tidak memakai token. */
export function VerifyEmail({ token }: { token: string }) {
  const [state, setState] = useState<'idle' | 'loading' | 'done' | 'error'>('idle');
  const [message, setMessage] = useState('');

  async function verify() {
    setState('loading');
    try {
      const result = await postJson('/api/v1/auth/email/verify', { token });
      setState(result.ok ? 'done' : 'error');
      setMessage(result.message ?? '');
    } catch {
      setState('error');
      setMessage('Tidak dapat menghubungi server. Coba lagi.');
    }
  }

  return (
    <Card title="Verifikasi email">
      {state === 'done' ? (
        <p role="status" data-testid="verify-done" className="text-center text-[12px] text-muted">
          Email terverifikasi. Sekarang Anda bisa masuk dengan email dan memakai lupa password.
        </p>
      ) : (
        <>
          {state === 'error' && (
            <p role="alert" className="mb-3 text-center text-[11px] text-out">
              {message || 'Verifikasi gagal.'}
            </p>
          )}
          <Button variant="dark" className="w-full" onClick={() => void verify()} disabled={state === 'loading'} data-testid="verify-button">
            {state === 'loading' ? 'Memverifikasi…' : 'Verifikasi email saya'}
          </Button>
        </>
      )}
      {BACK}
    </Card>
  );
}
