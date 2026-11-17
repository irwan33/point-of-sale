'use client';

import { Button, Field, Input, LoadingState, useToast } from '@pos/ui';
import { useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';

import { useAdminAuth } from '@/components/admin/admin-auth-provider';
import { getAdminErrorMessage } from '@/lib/api';

export default function AdminLoginPage() {
  const { admin, loading, login } = useAdminAuth();
  const router = useRouter();
  const { toast } = useToast();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (!loading && admin) {
      router.replace('/dashboard');
    }
  }, [admin, loading, router]);

  async function submit() {
    if (!email.trim() || !password) {
      setError('Email dan password wajib diisi.');
      return;
    }

    setSubmitting(true);
    setError('');

    try {
      await login(email.trim(), password);
      toast('Berhasil masuk.', 'success');
      router.replace('/dashboard');
    } catch (loginError) {
      const message = getAdminErrorMessage(loginError);
      setError(message);
      toast(message, 'error');
    } finally {
      setSubmitting(false);
    }
  }

  if (loading) {
    return (
      <main className="flex min-h-screen items-center justify-center bg-canvas">
        <LoadingState label="Memeriksa sesi admin..." />
      </main>
    );
  }

  return (
    <main className="flex min-h-screen items-center justify-center bg-canvas p-4 sm:p-8">
      <div className="w-full max-w-md rounded-[22px] border border-line bg-surface p-6 shadow-sm sm:p-8">
        <div className="mb-5 text-center">
          <div className="mx-auto mb-3 flex h-12 w-12 items-center justify-center rounded-full bg-action text-[15px] font-bold text-white">
            K
          </div>
          <h1 className="text-[21px] font-bold tracking-tight text-ink">Admin Tenant</h1>
          <p className="mt-1 text-[11px] text-muted">Masuk dengan akun admin internal.</p>
        </div>

        <div className="space-y-2">
          <Field label="Email">
            <Input
              type="email"
              value={email}
              onChange={(event) => setEmail(event.target.value)}
              autoComplete="username"
            />
          </Field>
          <Field label="Password">
            <Input
              type="password"
              value={password}
              onChange={(event) => setPassword(event.target.value)}
              autoComplete="current-password"
              onKeyDown={(event) => {
                if (event.key === 'Enter') {
                  void submit();
                }
              }}
            />
          </Field>
        </div>

        {error && <p className="mt-2 text-[10px] text-out">{error}</p>}

        <Button
          variant="dark"
          className="mt-4 w-full py-3"
          onClick={() => void submit()}
          disabled={submitting}
        >
          Masuk
        </Button>

        <p className="mt-4 text-center text-[10px] text-faint">
          Akun admin dibuat dari environment bootstrap saat seeding.
        </p>
      </div>
    </main>
  );
}
