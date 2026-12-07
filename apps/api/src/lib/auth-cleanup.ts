import { prismaAdmin } from './prisma';

export async function cleanupAuthData(now = new Date()) {
  const oldAuthEvents = await prismaAdmin.authEvent.deleteMany({
    where: { createdAt: { lt: new Date(now.getTime() - 180 * 86_400_000) } },
  });
  const expiredDrafts = await prismaAdmin.registrationDraft.deleteMany({
    where: { expiresAt: { lt: now } },
  });
  const expiredAccountTokens = await prismaAdmin.accountToken.deleteMany({ where: { expiresAt: { lt: now } } });
  // Baris kode dipakai untuk batas per jam; disimpan 24 jam lalu dihapus.
  const oldCodes = await prismaAdmin.verificationCode.deleteMany({
    where: { createdAt: { lt: new Date(now.getTime() - 86_400_000) } },
  });
  const expiredCaptcha = await prismaAdmin.captchaRedemption.deleteMany({ where: { expiresAt: { lt: now } } });
  return {
    authEvents: oldAuthEvents.count,
    registrationDrafts: expiredDrafts.count,
    captchaRedemptions: expiredCaptcha.count,
    accountTokens: expiredAccountTokens.count,
    verificationCodes: oldCodes.count,
  };
}
