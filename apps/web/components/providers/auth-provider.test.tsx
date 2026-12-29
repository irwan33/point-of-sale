import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, cleanup, render, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { AuthProvider, useAuth } from './auth-provider';

vi.mock('@/lib/api', () => ({
  apiFetch: vi.fn(async (path: string) => {
    if (path === '/auth/me') return { id: 's1', name: 'Pemilik', role: 'OWNER', permissions: [] };
    return {};
  }),
}));

afterEach(cleanup);

describe('AuthProvider', () => {
  it('keluar mengosongkan cache data akun sebelumnya', async () => {
    const queryClient = new QueryClient();
    queryClient.setQueryData(['modifiers', 'tenant-a'], [{ id: 'm1', name: 'Rahasia A' }]);
    let logout: () => void = () => undefined;
    function Grab() {
      logout = useAuth().logout;
      return null;
    }
    render(
      <QueryClientProvider client={queryClient}>
        <AuthProvider>
          <Grab />
        </AuthProvider>
      </QueryClientProvider>,
    );
    await waitFor(() => expect(queryClient.getQueryData(['modifiers', 'tenant-a'])).toBeDefined());

    act(() => logout());

    expect(queryClient.getQueryData(['modifiers', 'tenant-a'])).toBeUndefined();
  });
});
