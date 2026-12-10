'use client';

import { Button, SectionCard } from '@pos/ui';
import { useMutation } from '@tanstack/react-query';

import { useAuth } from '@/components/providers/auth-provider';
import { apiFetch, getApiErrorMessage } from '@/lib/api';

/** Tambah usaha (khusus pemilik): kode ganti usaha ke domain pusat, lalu langsung ke langkah data usaha baru. */
export function AddBusinessCard() {
  const { staff } = useAuth();
  const add = useMutation({
    mutationFn: () => apiFetch<{ redirectUrl: string }>('/auth/switch', { method: 'POST' }),
    onSuccess: (result) => {
      const url = new URL(result.redirectUrl);
      url.searchParams.set('next', 'tambah');
      window.location.assign(url.toString());
    },
  });

  if (staff?.role !== 'OWNER') return null;
  return (
    <SectionCard
      title="Usaha"
      description="Buka usaha baru dengan akun login yang sama. Setiap usaha punya alamat, paket, dan data sendiri."
    >
      <Button onClick={() => add.mutate()} disabled={add.isPending} data-testid="add-business">
        {add.isPending ? 'Membuka…' : '+ Tambah usaha'}
      </Button>
      {add.isError && (
        <p role="alert" className="mt-2 text-[10px] text-out">
          {getApiErrorMessage(add.error)}
        </p>
      )}
    </SectionCard>
  );
}
