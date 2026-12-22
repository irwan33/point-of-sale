import QRCode from 'qrcode';

import { getEnv } from '../env';
import { getTenantContext } from './tenant-context';

export function buildTableUrl(token: string): string {
  const env = getEnv();
  const url = new URL(env.PUBLIC_APP_URL);
  const slug = getTenantContext()?.tenantSlug;
  // Halaman /m/<token> mencari toko dari subdomain; domain utama menjawab "Toko untuk tenant ini belum tersedia".
  if (slug && url.hostname === env.domain.baseDomain) url.hostname = `${slug}.${url.hostname}`;
  return `${url.origin}/m/${token}`;
}

export async function renderQrDataUrl(value: string): Promise<string> {
  return QRCode.toDataURL(value, {
    errorCorrectionLevel: 'M',
    margin: 1,
    width: 280,
  });
}
