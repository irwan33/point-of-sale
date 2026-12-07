import { fakeOutbox } from '../../src/lib/email';

type WithHeaders = { headers: Record<string, unknown> };

/** Pasangan `nama=nilai` dari Set-Cookie; cookie yang dihapus (nilai kosong) dilewati. */
export function cookiesOf(response: WithHeaders): Record<string, string> {
  const raw = ([] as string[]).concat((response.headers['set-cookie'] as string | string[] | undefined) ?? []);
  const result: Record<string, string> = {};
  for (const cookie of raw) {
    const [pair] = cookie.split(';');
    const [name, ...value] = pair!.split('=');
    result[name!] = value.join('=');
  }
  return result;
}

/** Header Cookie dari beberapa respons berurutan (yang terakhir menang; nilai kosong menghapus). */
export function cookieJar(...responses: WithHeaders[]): string {
  const jar: Record<string, string> = {};
  for (const response of responses) {
    for (const [name, value] of Object.entries(cookiesOf(response))) {
      if (value) jar[name] = value;
      else delete jar[name];
    }
  }
  return Object.entries(jar)
    .map(([name, value]) => `${name}=${value}`)
    .join('; ');
}

export function messagesTo(email: string) {
  return fakeOutbox().filter((message) => message.to === email.toLowerCase());
}

/** Kode 6 digit terakhir yang dikirim ke email (kotak keluar palsu). */
export function lastCode(email: string): string {
  const text = messagesTo(email).at(-1)?.text ?? '';
  const match = text.match(/Kode verifikasi Anda: (\d{6})/);
  if (!match) throw new Error(`Tidak ada kode untuk ${email}`);
  return match[1]!;
}

export function otherCode(code: string): string {
  return code === '000000' ? '111111' : '000000';
}
