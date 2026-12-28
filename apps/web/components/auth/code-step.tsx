'use client';

import { Button, Input, Modal } from '@pos/ui';
import { useEffect, useState, type FormEvent, type ReactNode } from 'react';

export type CodePurpose = 'REGISTER' | 'LOGIN' | 'RESET';
export type ApiBody = { data?: Record<string, unknown>; error?: { message?: string; details?: { field?: string } } };

const RESEND_SECONDS = 60;

/**
 * Kolom terkunci sampai disentuh supaya browser tidak mengisi email/password tersimpan saat halaman dibuka.
 * Dibuka pada pointerdown (sebelum fokus, agar keyboard HP tetap muncul) dan pada fokus lewat Tab; saran browser tetap muncul saat kolom disentuh.
 */
export function useNoAutofill() {
  const [armed, setArmed] = useState(false);
  const arm = () => setArmed(true);
  return { readOnly: !armed, onPointerDown: arm, onFocus: arm };
}
// !important: Button menggabungkan kelas tanpa tailwind-merge, jadi warna aksen harus mengalahkan varian `dark`.
const ACCENT_BUTTON = '!border-action !bg-action hover:!bg-hover disabled:!border-[#e2e2e2] disabled:!bg-[#e2e2e2] disabled:!text-[#9a9a9a]';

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

/** a***z@domain: cukup untuk dikenali pemilik tanpa menampilkan alamat lengkap. */
export function maskEmail(email: string): string {
  const [local = '', domain = ''] = email.split('@');
  const visible = local.length <= 2 ? local.slice(0, 1) : `${local[0]}${'*'.repeat(Math.min(6, local.length - 2))}${local.at(-1)}`;
  return `${visible}@${domain}`;
}

/**
 * Dialog kode 6 digit (daftar, masuk, atur password): kode hanya di state memori, tidak di URL;
 * "Kirim ulang" aktif setelah 60 detik; "Kembali" menutup dialog. `children` untuk kolom tambahan (mis. password baru).
 */
export function CodeStep(props: {
  email: string;
  purpose: CodePurpose;
  submitLabel: string;
  onSubmit: (code: string) => Promise<string | null>;
  onCancel: () => void;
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
    <Modal open onClose={props.onCancel} closeOnBackdrop={false} size="md">
      <form onSubmit={submit} noValidate data-testid="code-form" className="-m-5">
        <div className="flex items-center justify-between border-b border-line px-6 py-4">
          <h2 className="text-[20px] font-bold tracking-tight text-ink">Verifikasi Email</h2>
          <button type="button" onClick={props.onCancel} aria-label="Tutup" className="text-[22px] leading-none text-muted hover:text-ink">
            ×
          </button>
        </div>
        <div className="space-y-4 px-6 py-5">
          <div data-testid="code-sent" className="text-[14px] text-ink">
            <p>Masukkan 6 digit kode verifikasi yang dikirimkan ke</p>
            <p className="mt-2 font-semibold">{maskEmail(props.email)}</p>
            <p className="mt-2 text-[12px] text-muted">Kode hanya dikirim bila email itu bisa dipakai. Berlaku 10 menit.</p>
          </div>
          <Input
            name="code"
            aria-label="Kode verifikasi"
            placeholder="Masukkan kode"
            inputMode="numeric"
            autoComplete="one-time-code"
            maxLength={6}
            value={code}
            onChange={(event) => setCode(event.target.value.replace(/\D/g, ''))}
            aria-invalid={Boolean(error)}
            className="h-12 !border-action text-[18px] tracking-[0.35em] placeholder:tracking-[0.25em]"
          />
          {error && (
            <p role="alert" className="text-[12px] text-out">
              {error}
            </p>
          )}
          {props.children}
          {notice && (
            <p role="status" className="text-[12px] text-ink" data-testid="code-notice">
              {notice}
            </p>
          )}
          <button
            type="button"
            disabled={wait > 0}
            onClick={() => void resend()}
            data-testid="code-resend"
            className="text-[13px] font-semibold text-action disabled:cursor-not-allowed disabled:text-faint"
          >
            {wait > 0 ? `Kirim ulang kode (${wait} d)` : 'Kirim ulang kode'}
          </button>
        </div>
        <div className="flex items-center justify-end gap-6 border-t border-line px-6 py-4">
          <button type="button" onClick={props.onCancel} className="text-[15px] font-semibold text-action hover:underline">
            Kembali
          </button>
          <Button type="submit" variant="dark" className={`h-11 px-6 text-[15px] ${ACCENT_BUTTON}`} disabled={pending || code.length !== 6} data-testid="code-submit">
            {pending ? 'Memeriksa…' : props.submitLabel}
          </Button>
        </div>
      </form>
    </Modal>
  );
}

export { ACCENT_BUTTON };
