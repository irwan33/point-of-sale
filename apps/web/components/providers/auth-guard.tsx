'use client';

import { useRouter } from 'next/navigation';
import { useEffect, type ReactNode } from 'react';

import { LoadingState } from '@pos/ui';

import { useAuth } from './auth-provider';

export function AuthGuard({ children }: { children: ReactNode }) {
  const { staff, loading } = useAuth();
  const router = useRouter();

  useEffect(() => {
    if (!loading && !staff) {
      router.replace('/login');
    }
  }, [loading, staff, router]);

  if (loading) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-canvas">
        <LoadingState label="Memeriksa sesi..." />
      </div>
    );
  }

  if (!staff) {
    return null;
  }

  return <>{children}</>;
}
