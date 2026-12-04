import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, expect, it, vi } from 'vitest';

import type * as Shared from '@pos/shared';

// Sumber tunggal harga: mengubah konstanta paket di konfigurasi mengubah teks kartu wizard.
vi.mock('@pos/shared', async () => {
  const actual = (await vi.importActual('@pos/shared')) as typeof Shared;
  return {
    ...actual,
    // Konfigurasi paket dengan harga Basic diubah, lewat fungsi kartu yang sama dengan produksi.
    signupPlanCards: () =>
      actual.signupPlanCards(actual.PLAN_CATALOG.map((plan) => (plan.code === 'BASIC' ? { ...plan, price: 77_000 } : plan))),
  };
});

import { RegisterForm } from './register-form';

afterEach(cleanup);

it('harga kartu Basic mengikuti konstanta paket', async () => {
  vi.stubGlobal('fetch', vi.fn(() => Promise.resolve({ ok: true, json: async () => ({ data: { available: true } }) })));
  render(<RegisterForm email="a@example.com" baseDomain="localhost" consentVersion="v1" fakeCaptcha />);
  await userEvent.type(screen.getByLabelText('Nama usaha'), 'Usaha Harga');
  await userEvent.type(screen.getByLabelText('Alamat URL'), 'usaha-harga');
  await userEvent.type(screen.getByLabelText('PIN pemilik (4 digit)'), '7395');
  await userEvent.type(screen.getByLabelText('Konfirmasi PIN'), '7395');
  await userEvent.click(screen.getByLabelText(/Saya menyetujui/));
  await userEvent.click(screen.getByLabelText(/Saya bukan robot/));
  await userEvent.click(screen.getByRole('button', { name: 'Lanjut ke pilih paket' }));
  expect(screen.getByTestId('plan-price-BASIC').textContent).toMatch(/77\.000/);
  expect(screen.getByTestId('plan-price-USAHA').textContent).toMatch(/50\.000/);
  vi.unstubAllGlobals();
});
