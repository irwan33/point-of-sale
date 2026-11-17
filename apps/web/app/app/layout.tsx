import type { ReactNode } from 'react';

import { AuthGuard } from '@/components/providers/auth-guard';
import { StaffShell } from '@/components/staff/staff-shell';

export default function StaffLayout({ children }: { children: ReactNode }) {
  return (
    <AuthGuard>
      <StaffShell>{children}</StaffShell>
    </AuthGuard>
  );
}
