import { MAX_INGREDIENT_QUANTITY, MAX_MONEY_VALUE } from '@pos/shared';

// Aturan baca angka CSV (spesifikasi P-007a): tidak menebak. Angka yang bisa berarti dua hal ditolak.

const RUPIAH_ERROR = 'Harga harus Rupiah bulat lebih dari 0.';

/** Kelompok ribuan sah: kelompok pertama 1-3 digit, sisanya tepat 3 digit. */
function joinThousands(groups: string[]): string | null {
  const [first = '', ...rest] = groups;
  if (!/^\d{1,3}$/.test(first) || rest.some((group) => !/^\d{3}$/.test(group))) {
    return null;
  }
  return groups.join('');
}

/** Pecah jadi bagian bulat (tanpa pemisah ribuan) dan pecahan; null bila bentuknya tidak sah. */
function splitNumber(value: string): { whole: string; fraction: string; ambiguous: boolean } | null {
  if (!/^[\d.,]+$/.test(value)) {
    return null;
  }

  const lastDot = value.lastIndexOf('.');
  const lastComma = value.lastIndexOf(',');

  if (lastDot >= 0 && lastComma >= 0) {
    // Dua jenis tanda: yang paling kanan desimal, yang lain ribuan.
    const decimalAt = Math.max(lastDot, lastComma);
    const thousandsSep = decimalAt === lastDot ? ',' : '.';
    const fraction = value.slice(decimalAt + 1);
    const whole = joinThousands(value.slice(0, decimalAt).split(thousandsSep));
    if (whole === null || !/^\d+$/.test(fraction)) {
      return null;
    }
    return { whole, fraction, ambiguous: false };
  }

  const sep = lastDot >= 0 ? '.' : lastComma >= 0 ? ',' : null;
  if (sep === null) {
    return { whole: value, fraction: '', ambiguous: false };
  }

  const parts = value.split(sep);
  if (parts.length > 2) {
    const whole = joinThousands(parts);
    return whole === null ? null : { whole, fraction: '', ambiguous: false };
  }

  const [whole = '', fraction = ''] = parts;
  if (!whole || !fraction) {
    return null;
  }
  // "1.500": bisa seribu lima ratus atau satu koma lima.
  const ambiguous = fraction.length === 3 && /^[1-9]\d{0,2}$/.test(whole);
  return { whole, fraction, ambiguous };
}

/** Harga jual: Rupiah bulat > 0. "Rp 25.000", "25,000", "25.000,00" = 25000. */
export function parseCsvRupiah(raw: string): number {
  const value = raw.trim().replace(/^rp\s*/i, '');
  const parts = splitNumber(value);
  if (!parts) {
    throw new Error(RUPIAH_ERROR);
  }

  let { whole, fraction } = parts;
  // Satu tanda + tepat 3 digit di kolom Rupiah = ribuan.
  if (parts.ambiguous) {
    whole = `${whole}${fraction}`;
    fraction = '';
  }
  if (/[^0]/.test(fraction)) {
    throw new Error(RUPIAH_ERROR);
  }

  const amount = Number(whole);
  if (!Number.isSafeInteger(amount) || amount <= 0 || amount > MAX_MONEY_VALUE) {
    throw new Error(RUPIAH_ERROR);
  }
  return amount;
}

/** Takaran atau harga per satuan: desimal titik atau koma, maksimal 4 angka di belakang. */
export function parseCsvDecimal(raw: string, options: { allowZero?: boolean } = {}): number {
  const value = raw.trim();
  const parts = splitNumber(value);
  if (!parts) {
    throw new Error(`Angka "${value}" tidak valid.`);
  }
  if (parts.ambiguous) {
    const decimal = parts.fraction.replace(/0+$/, '');
    throw new Error(`Angka "${value}" bisa berarti dua hal. Tulis ${parts.whole}${parts.fraction} atau ${parts.whole}${decimal ? `,${decimal}` : ''}.`);
  }
  if (parts.fraction.length > 4) {
    throw new Error(`Angka "${value}" maksimal 4 angka di belakang koma.`);
  }

  const amount = Number(parts.fraction ? `${parts.whole}.${parts.fraction}` : parts.whole);
  const tooSmall = options.allowZero ? amount < 0 : amount <= 0;
  if (!Number.isFinite(amount) || tooSmall || amount > MAX_INGREDIENT_QUANTITY) {
    throw new Error(`Angka "${value}" harus ${options.allowZero ? '0 atau lebih' : 'lebih dari 0'}.`);
  }
  return amount;
}

/**
 * Penulis angka untuk ekspor (P-007d): desimal koma, tanpa ribuan, maks 4 desimal.
 * Tepat 3 desimal diberi nol penutup ("1,1250") agar parseCsvDecimal tidak menganggapnya ambigu.
 */
export function formatCsvDecimal(value: number): string {
  const [whole = '0', rawFraction = ''] = value.toFixed(4).split('.');
  let fraction = rawFraction.replace(/0+$/, '');
  if (fraction.length === 3) {
    fraction += '0';
  }
  return fraction ? `${whole},${fraction}` : whole;
}

/** Rupiah bulat tanpa pemisah ribuan. */
export function formatCsvRupiah(value: number): string {
  return String(Math.round(value));
}
