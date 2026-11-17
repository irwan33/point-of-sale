'use client';

import { LoadingState } from '@pos/ui';
import { useRouter } from 'next/navigation';
import { useEffect, type ReactNode } from 'react';

import { useAdminAuth } from './admin-auth-provider';

export function AdminGuard({ children }: { children: ReactNode }) {
  const { admin, loading } = useAdminAuth();
  const router = useRouter();

  useEffect(() => {
    if (!loading && !admin) {
      router.replace('/login');
    }
  }, [admin, loading, router]);

  if (loading) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-canvas">
        <LoadingState label="Memeriksa sesi admin..." />
      </div>
    );
  }

  if (!admin) {
    return null;
  }

  return <>{children}</>;
}
