import QRCode from 'qrcode';

import { getEnv } from '../env';

export function buildTableUrl(token: string): string {
  const baseUrl = getEnv().PUBLIC_APP_URL.replace(/\/+$/, '');
  return `${baseUrl}/m/${token}`;
}

export async function renderQrDataUrl(value: string): Promise<string> {
  return QRCode.toDataURL(value, {
    errorCorrectionLevel: 'M',
    margin: 1,
    width: 280,
  });
}
