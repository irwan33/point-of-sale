'use client';

import { Button, Card, Field, Input, PageHeader } from '@pos/ui';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { Suspense, useState } from 'react';

import { apiFetch, getApiErrorMessage } from '@/lib/api';

function SetupOwnerForm() {
  const params = useSearchParams();
  const token = params.get('token') ?? '';
  const [pin, setPin] = useState('');
  const [confirm, setConfirm] = useState('');
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const [slug, setSlug] = useState('');

  async function submit() {
    if (!/^\d{4}$/.test(pin)) {
      setError('PIN harus 4 digit.');
      return;
    }
    if (pin !== confirm) {
      setError('Konfirmasi PIN tidak sama.');
      return;
    }

    setSaving(true);
    setError('');
    try {
      const result = await apiFetch<{ slug: string }>('/auth/owner/setup', {
        method: 'POST',
        body: { token, pin },
      });
      setSlug(result.slug);
    } catch (setupError) {
      setError(getApiErrorMessage(setupError));
    } finally {
      setSaving(false);
    }
  }

  if (!token) {
    return (
      <Card className="p-4">
        <p className="text-[12px] text-out">Token setup tidak ditemukan. Minta tautan baru dari admin.</p>
      </Card>
    );
  }

  if (slug) {
    const baseDomain = process.env.NEXT_PUBLIC_BASE_DOMAIN ?? 'localhost';
    const port = typeof window !== 'undefined' && window.location.port ? `:${window.location.port}` : '';
    const href = `${window.location.protocol}//${slug}.${baseDomain}${port}`;
    return (
      <Card className="p-4">
        <b className="text-[14px]">PIN OWNER tersimpan.</b>
        <p className="mt-1 text-[12px] text-muted">Akun OWNER sudah aktif dan dapat login.</p>
        <a href={href} className="mt-3 inline-block text-[12px] font-bold underline">
          Buka {href}
        </a>
      </Card>
    );
  }

  return (
    <Card className="p-4">
      <div className="space-y-2">
        <Field label="PIN OWNER baru" hint="4 digit, dibuat oleh Pemilik">
          <Input
            type="password"
            inputMode="numeric"
            maxLength={4}
            value={pin}
            onChange={(event) => setPin(event.target.value.replace(/\D/g, ''))}
          />
        </Field>
        <Field label="Ulangi PIN">
          <Input
            type="password"
            inputMode="numeric"
            maxLength={4}
            value={confirm}
            onChange={(event) => setConfirm(event.target.value.replace(/\D/g, ''))}
          />
        </Field>
        {error && <p className="text-[11px] text-out">{error}</p>}
        <Button variant="dark" onClick={() => void submit()} disabled={saving} className="w-full">
          {saving ? 'Menyimpan...' : 'Simpan PIN'}
        </Button>
        <p className="text-center text-[10px] text-muted">
          <Link href="/login" className="underline">Kembali ke login</Link>
        </p>
      </div>
    </Card>
  );
}

export default function SetupOwnerPage() {
  return (
    <main className="mx-auto min-h-screen max-w-lg p-4 sm:p-8">
      <PageHeader title="Setup OWNER" description="Buat PIN awal untuk akun Pemilik tenant." />
      <Suspense fallback={<Card className="p-4 text-[12px] text-muted">Memuat token setup...</Card>}>
        <SetupOwnerForm />
      </Suspense>
    </main>
  );
}
