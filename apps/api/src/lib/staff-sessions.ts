import type { Prisma } from '@pos/db';

type Tx = Prisma.TransactionClient;

/** Cabut semua sesi LOKA staf: naikkan session_version, cabut refresh token, batalkan handoff. */
export async function revokeStaffSessions(tx: Tx, staffId: string): Promise<void> {
  const now = new Date();
  await tx.staff.update({ where: { id: staffId }, data: { sessionVersion: { increment: 1 } } });
  await tx.refreshToken.updateMany({
    where: { type: 'STAFF', userId: staffId, revokedAt: null },
    data: { revokedAt: now },
  });
  await tx.handoffCode.updateMany({ where: { staffId, usedAt: null }, data: { usedAt: now } });
}

/** Jumlah metode login dashboard (D2): tautan Google + email terverifikasi. PIN tidak dihitung. */
export async function countDashboardLoginMethods(
  tx: Tx,
  staffId: string,
  options: { excludeGoogle?: boolean } = {},
): Promise<number> {
  const staff = await tx.staff.findUniqueOrThrow({
    where: { id: staffId },
    select: { email: true, emailVerifiedAt: true },
  });
  const google = options.excludeGoogle ? 0 : await tx.staffGoogleIdentity.count({ where: { staffId } });
  return google + (staff.email && staff.emailVerifiedAt ? 1 : 0);
}
