import type { Prisma } from '@pos/db';

import type { prismaAdmin } from './prisma';

type Tx = Prisma.TransactionClient;

/** Cabut semua sesi UbyKasir staf: naikkan session_version, cabut refresh token, batalkan handoff. */
export async function revokeStaffSessions(tx: Tx, staffId: string): Promise<void> {
  const now = new Date();
  await tx.staff.update({ where: { id: staffId }, data: { sessionVersion: { increment: 1 } } });
  await tx.refreshToken.updateMany({
    where: { type: 'STAFF', userId: staffId, revokedAt: null },
    data: { revokedAt: now },
  });
  await tx.handoffCode.updateMany({ where: { staffId, usedAt: null }, data: { usedAt: now } });
}

/** Audit log tenant untuk perubahan akun staf (entitas STAFF). */
export async function writeStaffAudit(
  client: Tx | typeof prismaAdmin,
  input: {
    tenantId: string;
    staffId: string;
    actor: { id: string | null; name: string };
    action: string;
    metadata?: Prisma.InputJsonValue;
  },
): Promise<void> {
  const staff = await client.staff.findUnique({ where: { id: input.staffId }, select: { storeId: true } });
  if (!staff) return;
  await client.auditLog.create({
    data: {
      tenantId: input.tenantId,
      storeId: staff.storeId,
      actorStaffId: input.actor.id,
      actorName: input.actor.name,
      action: input.action,
      entityType: 'STAFF',
      entityId: input.staffId,
      metadata: input.metadata,
    },
  });
}
