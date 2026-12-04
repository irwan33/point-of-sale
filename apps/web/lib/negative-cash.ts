import { apiFetch } from '@/lib/api';
import type { FinancialReport } from '@/lib/types';

function pad(value: number): string {
  return String(value).padStart(2, '0');
}

function today(): string {
  const date = new Date();
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

function money(value: number): string {
  return `Rp ${Math.round(value).toLocaleString('id-ID')}`;
}

/** `withBalance` false (paket tanpa Neraca): saldo kas tidak tersedia, jadi tidak ada pemeriksaan. */
export async function confirmNegativeCash(amount: number, label: string, withBalance = true): Promise<boolean> {
  if (!(amount > 0) || !withBalance) return true;
  const date = today();
  try {
    const report = await apiFetch<FinancialReport>(
      `/reports/financial?from=${date}&to=${date}&asOf=${date}`,
    );
    if (!report.balance) return true;
    const cash = report.balance.assets.current.cash;
    if (cash - amount >= -0.01) return true;
    return window.confirm(
      `Kas tersedia ${money(cash)} lebih kecil dari ${label} ${money(amount)}. Lanjutkan? Kas akan menjadi ${money(cash - amount)}.`,
    );
  } catch {
    return true;
  }
}
