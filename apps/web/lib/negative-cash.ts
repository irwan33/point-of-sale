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

export async function confirmNegativeCash(amount: number, label: string): Promise<boolean> {
  if (!(amount > 0)) return true;
  const date = today();
  try {
    const report = await apiFetch<FinancialReport>(
      `/reports/financial?from=${date}&to=${date}&asOf=${date}`,
    );
    const cash = report.balance.assets.current.cash;
    if (cash - amount >= -0.01) return true;
    return window.confirm(
      `Kas tersedia ${money(cash)} lebih kecil dari ${label} ${money(amount)}. Lanjutkan? Kas akan menjadi ${money(cash - amount)}.`,
    );
  } catch {
    return true;
  }
}
