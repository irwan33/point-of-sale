'use client';

import { passwordSchema } from '@pos/shared';
import { Badge, Button, Field, Input, SectionCard } from '@pos/ui';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState, type FormEvent } from 'react';

import { PasswordInput } from '@/components/auth/password-input';
import { useAuth } from '@/components/providers/auth-provider';
import { ApiError, apiFetch, getApiErrorMessage } from '@/lib/api';

type Account = {
  linked: boolean;
  username: string | null;
  email: string | null;
  emailVerified: boolean;
  hasPassword: boolean;
};
type FieldName = 'email' | 'code' | 'currentPassword' | 'password' | 'confirm';

const fieldOf = (error: unknown) => (error instanceof ApiError ? (error.details as { field?: FieldName } | undefined)?.field : undefined);

/** Akun login dashboard: email terverifikasi lewat kode 6 digit, lalu password. PIN tetap untuk kasir/dapur. */
export function AccountPasswordCard() {
  const { staff } = useAuth();
  const queryClient = useQueryClient();
  const [form, setForm] = useState<Record<FieldName, string>>({ email: '', code: '', currentPassword: '', password: '', confirm: '' });
  const [errors, setErrors] = useState<Partial<Record<FieldName, string>>>({});
  const [codeSent, setCodeSent] = useState(false);
  const [notice, setNotice] = useState('');
  const dashboard = staff?.role === 'OWNER' || staff?.role === 'MANAGER';
  const account = useQuery({ queryKey: ['auth', 'me', 'account'], queryFn: () => apiFetch<Account>('/auth/me/account'), enabled: dashboard });
  const set = (name: FieldName) => (event: { target: { value: string } }) => setForm((current) => ({ ...current, [name]: event.target.value }));
  const fail = (fallback: FieldName) => (error: unknown) => setErrors({ [fieldOf(error) ?? fallback]: getApiErrorMessage(error) });

  const sendCode = useMutation({
    mutationFn: () => apiFetch<{ sent: boolean }>('/auth/me/email/code', { method: 'POST', body: { email: form.email.trim().toLowerCase() } }),
    onSuccess: () => {
      setCodeSent(true);
      setNotice('Kode 6 digit dikirim ke email. Berlaku 10 menit.');
    },
    onError: fail('email'),
  });
  const confirmCode = useMutation({
    mutationFn: () =>
      apiFetch<{ emailVerified: boolean }>('/auth/me/email/confirm', {
        method: 'POST',
        body: { email: form.email.trim().toLowerCase(), code: form.code.trim() },
      }),
    onSuccess: () => {
      setCodeSent(false);
      setForm((current) => ({ ...current, code: '' }));
      setNotice('Email terverifikasi.');
      void queryClient.invalidateQueries({ queryKey: ['auth', 'me'] });
    },
    onError: fail('code'),
  });
  const save = useMutation({
    mutationFn: (body: Record<string, string>) => apiFetch<{ saved: boolean }>('/auth/me/password', { method: 'POST', body }),
    // Password berubah mengakhiri semua sesi (session_version naik): masuk lagi.
    onSuccess: () => window.location.assign('/login'),
    onError: fail('password'),
  });

  if (!dashboard) return null;
  const data = account.data;
  const canSetPassword = Boolean(data && (data.emailVerified || data.username));

  function onSendCode(event: FormEvent) {
    event.preventDefault();
    setNotice('');
    if (!/^\S+@\S+\.\S+$/.test(form.email.trim())) return setErrors({ email: 'Email tidak valid.' });
    if (codeSent && !/^\d{6}$/.test(form.code.trim())) return setErrors({ code: 'Kode harus 6 digit angka.' });
    setErrors({});
    if (codeSent) confirmCode.mutate();
    else sendCode.mutate();
  }

  function onSavePassword(event: FormEvent) {
    event.preventDefault();
    const next: Partial<Record<FieldName, string>> = {};
    if (data?.hasPassword && !form.currentPassword) next.currentPassword = 'Isi password saat ini.';
    const password = passwordSchema.safeParse(form.password);
    if (!password.success) next.password = password.error.issues[0]?.message;
    if (form.password !== form.confirm) next.confirm = 'Konfirmasi password tidak sama.';
    setErrors(next);
    setNotice('');
    if (Object.keys(next).length > 0) return;
    save.mutate({ ...(data?.hasPassword ? { currentPassword: form.currentPassword } : {}), password: form.password });
  }

  return (
    <SectionCard
      title="Login email + password"
      description="Login dashboard di halaman Masuk dengan email, password, dan kode 6 digit. Setelah masuk tetap memilih usaha, peran, lalu PIN."
      action={
        <Badge tone={data?.hasPassword ? 'ok' : 'muted'} data-testid="account-password-status">
          {data?.hasPassword ? 'Aktif' : 'Belum diatur'}
        </Badge>
      }
    >
      {data?.email && data.emailVerified ? (
        <p className="mb-2 text-[12px]" data-testid="account-email">
          Email: <b>{data.email}</b> <Badge tone="ok">Terverifikasi</Badge>
          {data.username && <> · Username lama: <b>{data.username}</b></>}
        </p>
      ) : (
        <form className="mb-3 space-y-2" onSubmit={onSendCode} noValidate data-testid="account-email-form">
          <Field label="Email" hint="Kode 6 digit dikirim ke email ini untuk membuktikan kepemilikan." error={errors.email}>
            <Input name="email" type="email" autoComplete="email" value={form.email} onChange={set('email')} disabled={codeSent} />
          </Field>
          {codeSent && (
            <Field label="Kode verifikasi" error={errors.code}>
              <Input name="code" inputMode="numeric" autoComplete="one-time-code" maxLength={6} value={form.code} onChange={set('code')} />
            </Field>
          )}
          <Button type="submit" size="sm" variant="dark" disabled={!data || sendCode.isPending || confirmCode.isPending} data-testid="account-email-submit">
            {codeSent ? 'Verifikasi email' : 'Kirim kode'}
          </Button>
        </form>
      )}
      {notice && (
        <p role="status" className="mb-2 text-[11px] text-ink" data-testid="account-password-notice">
          {notice}
        </p>
      )}
      {canSetPassword && (
        <form className="space-y-2" onSubmit={onSavePassword} noValidate data-testid="account-password-form">
          {data?.hasPassword && (
            <Field label="Password saat ini" error={errors.currentPassword}>
              <PasswordInput name="currentPassword" autoComplete="current-password" value={form.currentPassword} onChange={set('currentPassword')} />
            </Field>
          )}
          <Field label={data?.hasPassword ? 'Password baru' : 'Password'} hint="10-128 karakter. Hindari password yang umum." error={errors.password}>
            <PasswordInput name="password" autoComplete="new-password" value={form.password} onChange={set('password')} />
          </Field>
          <Field label="Konfirmasi password" error={errors.confirm}>
            <PasswordInput name="confirm" autoComplete="new-password" value={form.confirm} onChange={set('confirm')} />
          </Field>
          <Button type="submit" size="sm" variant="dark" disabled={save.isPending} data-testid="account-password-submit">
            {save.isPending ? 'Menyimpan…' : data?.hasPassword ? 'Ganti password' : 'Simpan password'}
          </Button>
        </form>
      )}
    </SectionCard>
  );
}
