import type { Prisma } from '@pos/db';

import { getEnv } from '../env';
import { createEmailSender } from './email';

/**
 * Menautkan staf (OWNER buatan admin; MANAGER, kasir, dapur buatan pemilik/manajer) ke identitas email global.
 * Identitas baru belum berpassword: pemiliknya memakai "Lupa password" (kode ke email) untuk mengatur password.
 */
export async function linkStaffEmail(
  tx: Prisma.TransactionClient,
  input: { tenantId: string; staffId: string; email: string; name: string },
): Promise<void> {
  const identity = await tx.accountIdentity.upsert({
    where: { email: input.email },
    update: {},
    create: { email: input.email, emailVerified: false, name: input.name.slice(0, 200) },
  });
  await tx.staffIdentity.create({ data: { tenantId: input.tenantId, staffId: input.staffId, identityId: identity.id } });
}

const ROLE_NOUN: Record<string, string> = { OWNER: 'pemilik', MANAGER: 'manajer', CASHIER: 'kasir', KITCHEN: 'staf dapur' };

/** Pemberitahuan tanpa kode atau token: cara masuk pertama kali lewat halaman atur password. */
export async function sendAccountAccessNotice(input: { email: string; tenantName: string; role: string }): Promise<void> {
  const env = getEnv();
  const noun = ROLE_NOUN[input.role] ?? 'staf';
  await createEmailSender(env).send({
    to: input.email,
    subject: `Akses ${noun} UbyKasir untuk ${input.tenantName}`,
    text: [
      `Email ini ditambahkan sebagai ${noun} usaha "${input.tenantName}" di UbyKasir.`,
      `Untuk masuk pertama kali, buka ${new URL('/lupa-password', env.AUTH_CENTRAL_URL).toString()} dan atur password dengan kode yang dikirim ke email ini.`,
      'Abaikan email ini bila Anda tidak mengenal usaha tersebut.',
    ].join('\n'),
  });
}
