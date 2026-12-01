'use client';

import { Badge, Button, Field, Input, SectionCard } from '@pos/ui';
import { useMutation, useQuery } from '@tanstack/react-query';
import { useState } from 'react';

import { useAuth } from '@/components/providers/auth-provider';
import { apiFetch, getApiErrorMessage } from '@/lib/api';

type GoogleLinkStatus = { linked: boolean; googleEmail: string | null; staffEmail: string | null };

/** Menautkan Google ke staf yang sedang login lewat undangan untuk diri sendiri; pelepasan tautan hanya lewat API. */
export function GoogleLinkCard() {
  const { staff } = useAuth();
  const [email, setEmail] = useState<string | null>(null);
  const status = useQuery({
    queryKey: ['auth', 'me', 'google'],
    queryFn: () => apiFetch<GoogleLinkStatus>('/auth/me/google'),
  });
  const link = useMutation({
    mutationFn: (inviteEmail: string) =>
      apiFetch<{ url: string }>(`/staff/${staff?.id}/google-invitations`, {
        method: 'POST',
        body: { email: inviteEmail },
      }),
    onSuccess: (result) => window.location.assign(result.url),
  });

  if (!staff || (staff.role !== 'OWNER' && staff.role !== 'MANAGER')) return null;
  const data = status.data;
  const value = email ?? data?.staffEmail ?? '';

  return (
    <SectionCard
      title="Akun Google"
      description="Masuk ke dashboard dengan akun Google selain PIN."
      action={
        <Badge tone={data?.linked ? 'ok' : 'muted'} data-testid="google-link-status">
          {data?.linked ? 'Tertaut' : 'Belum tertaut'}
        </Badge>
      }
    >
      {data?.linked ? (
        <p className="text-[12px]" data-testid="google-link-email">
          {data.googleEmail}
        </p>
      ) : (
        <form
          className="space-y-2"
          onSubmit={(event) => {
            event.preventDefault();
            link.mutate(value.trim().toLowerCase());
          }}
        >
          <Field label="Email Google" error={link.isError ? getApiErrorMessage(link.error) : undefined}>
            <Input
              type="email"
              required
              value={value}
              onChange={(event) => setEmail(event.target.value)}
              data-testid="google-link-input"
            />
          </Field>
          <Button type="submit" size="sm" disabled={!data || link.isPending} data-testid="google-link-button">
            Tautkan akun Google
          </Button>
        </form>
      )}
    </SectionCard>
  );
}
