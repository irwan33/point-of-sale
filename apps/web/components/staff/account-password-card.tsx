'use client';

import { passwordSchema, usernameSchema } from '@pos/shared';
import { Badge, Button, Field, Input, SectionCard } from '@pos/ui';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState, type FormEvent } from 'react';

import { PasswordInput } from '@/components/auth/password-input';
import { useAuth } from '@/components/providers/auth-provider';
import { ApiError, apiFetch, getApiErrorMessage } from '@/lib/api';

type Account = {
  linked: boolean;
  google: boolean;
  username: string | null;
  email: string | null;
  emailVerified: boolean;
  hasPassword: boolean;
};
type FieldName = 'username' | 'email' | 'currentPassword' | 'password' | 'confirm';

/** Username/email + password pada identitas akun yang sama dengan Google (tanpa akun ganda). */
export function AccountPasswordCard() {
  const { staff } = useAuth();
  const queryClient = useQueryClient();
  const [form, setForm] = useState<Record<FieldName, string>>({ username: '', email: '', currentPassword: '', password: '', confirm: '' });
  const [errors, setErrors] = useState<Partial<Record<FieldName, string>>>({});
  const [notice, setNotice] = useState('');
  const dashboard = staff?.role === 'OWNER' || staff?.role === 'MANAGER';
  const account = useQuery({ queryKey: ['auth', 'me', 'account'], queryFn: () => apiFetch<Account>('/auth/me/account'), enabled: dashboard });
  const save = useMutation({
    mutationFn: (body: Record<string, string>) =>
      apiFetch<{ emailVerified: boolean; verificationSent: boolean }>('/auth/me/password', { method: 'POST', body }),
    onSuccess: (result) => {
      setForm({ username: '', email: '', currentPassword: '', password: '', confirm: '' });
      setNotice(
        result.verificationSent
          ? 'Akun tersimpan. Buka tautan verifikasi di email Anda agar bisa masuk dengan email dan memakai lupa password.'
          : 'Password tersimpan.',
      );
      void queryClient.invalidateQueries({ queryKey: ['auth', 'me'] });
    },
    onError: (error) => {
      const field = error instanceof ApiError ? (error.details as { field?: FieldName } | undefined)?.field : undefined;
      setErrors(field ? { [field]: getApiErrorMessage(error) } : { password: getApiErrorMessage(error) });
    },
  });
  const resend = useMutation({
    mutationFn: () => apiFetch<{ verificationSent: boolean }>('/auth/me/email/verify', { method: 'POST' }),
    onSuccess: () => setNotice('Tautan verifikasi dikirim ulang.'),
  });

  if (!dashboard) return null;
  const data = account.data;
  const creating = data && !data.linked;
  const needsUsername = data && !data.username;
  const set = (name: FieldName) => (event: { target: { value: string } }) => setForm((current) => ({ ...current, [name]: event.target.value }));

  function onSubmit(event: FormEvent) {
    event.preventDefault();
    const next: Partial<Record<FieldName, string>> = {};
    if (needsUsername) {
      const username = usernameSchema.safeParse(form.username);
      if (!username.success) next.username = username.error.issues[0]?.message;
    }
    if (creating && !/^\S+@\S+\.\S+$/.test(form.email.trim())) next.email = 'Email tidak valid.';
    if (data?.hasPassword && !form.currentPassword) next.currentPassword = 'Isi password saat ini.';
    const password = passwordSchema.safeParse(form.password);
    if (!password.success) next.password = password.error.issues[0]?.message;
    if (form.password !== form.confirm) next.confirm = 'Konfirmasi password tidak sama.';
    setErrors(next);
    setNotice('');
    if (Object.keys(next).length > 0) return;
    save.mutate({
      ...(needsUsername ? { username: form.username.trim().toLowerCase() } : {}),
      ...(creating ? { email: form.email.trim().toLowerCase() } : {}),
      ...(data?.hasPassword ? { currentPassword: form.currentPassword } : {}),
      password: form.password,
    });
  }

  return (
    <SectionCard
      title="Login username/email + password"
      description="Alternatif login Google untuk dashboard. Setelah masuk tetap memilih usaha, peran, lalu PIN."
      action={
        <Badge tone={data?.hasPassword ? 'ok' : 'muted'} data-testid="account-password-status">
          {data?.hasPassword ? 'Aktif' : 'Belum diatur'}
        </Badge>
      }
    >
      {data?.username && (
        <p className="mb-2 text-[12px]" data-testid="account-username">
          Username: <b>{data.username}</b>
          {data.email && (
            <>
              {' '}· Email: <b>{data.email}</b>{' '}
              {data.emailVerified ? (
                <Badge tone="ok">Terverifikasi</Badge>
              ) : (
                <Button variant="ghost" size="sm" onClick={() => resend.mutate()} disabled={resend.isPending}>
                  Kirim ulang verifikasi
                </Button>
              )}
            </>
          )}
        </p>
      )}
      <form className="space-y-2" onSubmit={onSubmit} noValidate data-testid="account-password-form">
        {needsUsername && (
          <Field label="Username" error={errors.username}>
            <Input name="username" autoComplete="username" value={form.username} onChange={set('username')} />
          </Field>
        )}
        {creating && (
          <Field label="Email" hint="Untuk login dengan email dan pemulihan password." error={errors.email}>
            <Input name="email" type="email" autoComplete="email" value={form.email} onChange={set('email')} />
          </Field>
        )}
        {data?.hasPassword && (
          <Field label="Password saat ini" error={errors.currentPassword}>
            <PasswordInput name="currentPassword" autoComplete="current-password" value={form.currentPassword} onChange={set('currentPassword')} />
          </Field>
        )}
        <Field label={data?.hasPassword ? 'Password baru' : 'Password'} hint="Minimal 10 karakter, memuat huruf dan angka." error={errors.password}>
          <PasswordInput name="password" autoComplete="new-password" value={form.password} onChange={set('password')} />
        </Field>
        <Field label="Konfirmasi password" error={errors.confirm}>
          <PasswordInput name="confirm" autoComplete="new-password" value={form.confirm} onChange={set('confirm')} />
        </Field>
        {notice && (
          <p role="status" className="text-[11px] text-ink" data-testid="account-password-notice">
            {notice}
          </p>
        )}
        <Button type="submit" size="sm" variant="dark" disabled={!data || save.isPending} data-testid="account-password-submit">
          {save.isPending ? 'Menyimpan…' : data?.hasPassword ? 'Ganti password' : 'Simpan'}
        </Button>
      </form>
    </SectionCard>
  );
}
