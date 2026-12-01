import { prismaAdmin } from './prisma';

export async function cleanupAuthData(now = new Date()) {
  const expiredOAuth = await prismaAdmin.oAuthTransaction.deleteMany({
    where: { expiresAt: { lt: now } },
  });
  const oldAuthEvents = await prismaAdmin.authEvent.deleteMany({
    where: { createdAt: { lt: new Date(now.getTime() - 180 * 86_400_000) } },
  });
  const expiredDrafts = await prismaAdmin.registrationDraft.deleteMany({
    where: { expiresAt: { lt: now } },
  });
  const expiredAccountTokens = await prismaAdmin.accountToken.deleteMany({ where: { expiresAt: { lt: now } } });
  const expiredCaptcha = await prismaAdmin.captchaRedemption.deleteMany({ where: { expiresAt: { lt: now } } });
  return {
    oauthTransactions: expiredOAuth.count,
    authEvents: oldAuthEvents.count,
    registrationDrafts: expiredDrafts.count,
    captchaRedemptions: expiredCaptcha.count,
    accountTokens: expiredAccountTokens.count,
  };
}
