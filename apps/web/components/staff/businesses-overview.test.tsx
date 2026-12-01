import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

const apiFetch = vi.hoisted(() => vi.fn());
vi.mock('@/lib/api', async () => ({
  ...((await vi.importActual('@/lib/api')) as Record<string, unknown>),
  apiFetch: (...args: unknown[]) => apiFetch(...args),
}));

import { BusinessesOverview } from './businesses-overview';

afterEach(() => {
  cleanup();
  apiFetch.mockReset();
});

const row = (slug: string, current: boolean, revenueToday: number, revenueMonth: number) => ({
  slug,
  name: `Usaha ${slug}`,
  current,
  outlets: 1,
  revenueToday,
  revenueMonth,
  paidToday: 2,
});

function renderOverview(data: unknown) {
  apiFetch.mockResolvedValue(data);
  return render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <BusinessesOverview />
    </QueryClientProvider>,
  );
}

describe('omset semua usaha di beranda pemilik', () => {
  it('menampilkan total hari ini dan bulan ini serta baris per usaha', async () => {
    renderOverview({ totalToday: 170_000, totalMonth: 900_000, businesses: [row('a', true, 120_000, 600_000), row('b', false, 50_000, 300_000)] });
    expect(await screen.findByTestId('businesses-overview')).toBeTruthy();
    expect(apiFetch).toHaveBeenCalledWith('/dashboard/businesses');
    expect(screen.getByTestId('businesses-total-today').textContent).toMatch(/170\.000/);
    expect(screen.getByTestId('businesses-total-month').textContent).toMatch(/900\.000/);
    expect(screen.getByTestId('business-a').textContent).toContain('Saat ini');
    expect(screen.getByTestId('business-b').textContent).toMatch(/50\.000.*300\.000/);
  });

  it('tidak tampil bila pemilik hanya punya satu usaha', async () => {
    renderOverview({ totalToday: 1, totalMonth: 1, businesses: [row('a', true, 1, 1)] });
    await waitFor(() => expect(apiFetch).toHaveBeenCalled());
    expect(screen.queryByTestId('businesses-overview')).toBeNull();
  });
});
