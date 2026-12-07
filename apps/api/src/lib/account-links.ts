import type { Prisma } from '@pos/db';

import { getEnv } from '../env';
import { createEmailSender } from './email';

/**
 * Menautkan staf dashboard (OWNER buatan admin, MANAGER buatan OWNER) ke identitas email global.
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

/** Pemberitahuan tanpa kode atau token: cara masuk pertama kali lewat halaman atur password. */
export async function sendAccountAccessNotice(input: { email: string; tenantName: string; role: string }): Promise<void> {
  const env = getEnv();
  await createEmailSender(env).send({
    to: input.email,
    subject: `Akses ${input.role === 'OWNER' ? 'pemilik' : 'manajer'} UbyKasir untuk ${input.tenantName}`,
    text: [
      `Email ini ditambahkan sebagai ${input.role === 'OWNER' ? 'pemilik' : 'manajer'} usaha "${input.tenantName}" di UbyKasir.`,
      `Untuk masuk pertama kali, buka ${new URL('/lupa-password', env.AUTH_CENTRAL_URL).toString()} dan atur password dengan kode yang dikirim ke email ini.`,
      'Abaikan email ini bila Anda tidak mengenal usaha tersebut.',
    ].join('\n'),
  });
}
