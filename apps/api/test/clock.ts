import { vi } from 'vitest';

/**
 * Jam uji yang dapat diatur: hanya `Date` yang dipalsukan (timer, Prisma, dan Fastify tetap memakai waktu asli)
 * dan jam tetap berjalan dari titik awal. `TEST_NOW` (ISO) menimpa titik awal untuk menguji tanggal lain.
 */
export function useTestClock(defaultNow: string): Date {
  const now = new Date(process.env.TEST_NOW ?? defaultNow);
  vi.useFakeTimers({ toFake: ['Date'], now, shouldAdvanceTime: true });
  return now;
}

export function useRealClock(): void {
  vi.useRealTimers();
}
