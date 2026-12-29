'use client';

import { useQueryClient } from '@tanstack/react-query';
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react';

import { apiFetch } from '@/lib/api';
import { clearStoredToken, setStoredToken } from '@/lib/token';
import type { StaffDto } from '@/lib/types';

interface AuthContextValue {
  staff: StaffDto | null;
  loading: boolean;
  login: (staffId: string, pin: string) => Promise<StaffDto>;
  logout: () => void;
  refresh: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const queryClient = useQueryClient();
  const [staff, setStaff] = useState<StaffDto | null>(null);
  const [loading, setLoading] = useState(true);

  const refresh = useCallback(async () => {
    try {
      const current = await apiFetch<StaffDto>('/auth/me');
      setStaff(current);
    } catch {
      clearStoredToken();
      setStaff(null);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  const login = useCallback(async (staffId: string, pin: string) => {
    const result = await apiFetch<{ token: string; staff: StaffDto }>('/auth/staff/login', {
      method: 'POST',
      body: { staffId, pin },
      token: null,
    });

    setStoredToken(result.token);
    setStaff(result.staff);
    return result.staff;
  }, []);

  const logout = useCallback(() => {
    void apiFetch('/auth/logout', { method: 'POST' }).catch(() => undefined);
    clearStoredToken();
    setStaff(null);
    // Data akun sebelumnya (produk, tambahan, paket) tidak boleh tersisa di cache untuk akun berikutnya.
    queryClient.clear();
  }, [queryClient]);

  const value = useMemo(
    () => ({ staff, loading, login, logout, refresh }),
    [staff, loading, login, logout, refresh],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  const context = useContext(AuthContext);
  if (!context) {
    throw new Error('useAuth harus dipakai di dalam AuthProvider');
  }

  return context;
}
