import type { Prisma } from '@pos/db';

import { prisma } from './prisma';
import type { AuditActor } from '../types';

export async function writeAudit(
  actor: AuditActor,
  action: string,
  entityType: string,
  entityId?: string,
  metadata?: Prisma.InputJsonValue,
): Promise<void> {
  await prisma.auditLog.create({
    data: {
      tenantId: actor.tenantId,
      storeId: actor.storeId,
      actorStaffId: actor.id ?? null,
      actorName: actor.name,
      action,
      entityType,
      entityId: entityId ?? null,
      metadata: metadata ?? undefined,
    },
  });
}
