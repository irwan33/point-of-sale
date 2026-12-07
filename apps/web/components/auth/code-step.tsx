'use client';

import { Button, Field, Input } from '@pos/ui';
import { useEffect, useState, type FormEvent, type ReactNode } from 'react';

export type CodePurpose = 'REGISTER' | 'LOGIN' | 'RESET';
export type ApiBody = { data?: Record<string, unknown>; error?: { message?: string; details?: { field?: string } } };

const RESEND_SECONDS = 60;

export async function postJson(url: string, payload: unknown): Promise<{ ok: boolean; status: number; body: ApiBody }> {
  const response = await fetch(url, {
    method: 'POST',
    headers: { 'content-type': 'application/json', accept: 'application/json' },
    body: JSON.stringify(payload),
  });
  return { ok: response.ok, status: response.status, body: (await response.json().catch(() => ({}))) as ApiBody };
}

export function errorText(status: number, body: ApiBody, fallback: string): string {
  if (status === 429) return body.error?.message ?? 'Terlalu banyak percobaan. Tunggu sebentar, lalu coba lagi.';
  return body.error?.message ?? fallback;
}

/**
 * Langkah kode 6 digit (daftar, masuk, atur password): kode hanya di state memori, tidak di URL;
 * "Kirim ulang" aktif setelah 60 detik. `children` untuk kolom tambahan (mis. password baru).
 */
export function CodeStep(props: {
  email: string;
  purpose: CodePurpose;
  submitLabel: string;
  onSubmit: (code: string) => Promise<string | null>;
  children?: ReactNode;
}) {
  const [code, setCode] = useState('');
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [pending, setPending] = useState(false);
  const [wait, setWait] = useState(RESEND_SECONDS);

  useEffect(() => {
    if (wait <= 0) return;
    const timer = setTimeout(() => setWait((value) => value - 1), 1000);
    return () => clearTimeout(timer);
  }, [wait]);

  async function submit(event: FormEvent) {
    event.preventDefault();
    setNotice('');
    if (!/^\d{6}$/.test(code.trim())) return setError('Kode harus 6 digit angka.');
    setPending(true);
    try {
      setError((await props.onSubmit(code.trim())) ?? '');
    } catch {
      setError('Tidak dapat menghubungi server. Coba lagi.');
    }
    setPending(false);
  }

  async function resend() {
    setError('');
    setNotice('');
    try {
      const result = await postJson('/api/v1/auth/code/resend', { email: props.email, purpose: props.purpose });
      if (result.ok) {
        setNotice('Kode baru dikirim. Kode sebelumnya tidak berlaku lagi.');
        setWait(RESEND_SECONDS);
      } else {
        setError(errorText(result.status, result.body, 'Kode tidak dapat dikirim ulang.'));
      }
    } catch {
      setError('Tidak dapat menghubungi server. Coba lagi.');
    }
  }

  return (
    <form className="space-y-3" onSubmit={submit} noValidate data-testid="code-form">
      <p className="rounded-xl bg-canvas px-3 py-2 text-[12px] text-muted" data-testid="code-sent">
        Kode 6 digit dikirim ke <strong className="text-ink">{props.email}</strong> bila email itu bisa dipakai. Berlaku 10 menit.
      </p>
      <Field label="Kode verifikasi" error={error || undefined}>
        <Input
          name="code"
          inputMode="numeric"
          autoComplete="one-time-code"
          maxLength={6}
          value={code}
          onChange={(event) => setCode(event.target.value.replace(/\D/g, ''))}
          aria-invalid={Boolean(error)}
        />
      </Field>
      {props.children}
      {notice && (
        <p role="status" className="text-[11px] text-ink" data-testid="code-notice">
          {notice}
        </p>
      )}
      <Button type="submit" variant="dark" className="w-full" disabled={pending} data-testid="code-submit">
        {pending ? 'Memeriksa…' : props.submitLabel}
      </Button>
      <Button type="button" variant="ghost" className="w-full" disabled={wait > 0} onClick={() => void resend()} data-testid="code-resend">
        {wait > 0 ? `Kirim ulang kode (${wait} d)` : 'Kirim ulang kode'}
      </Button>
    </form>
  );
}
