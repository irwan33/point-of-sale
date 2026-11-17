import type { Prisma } from '@pos/db';

import { prismaAdmin as prisma } from './prisma';
import type { AdminContext } from '../types';

export async function writeAdminAudit(input: {
  actor: AdminContext;
  action: string;
  entityType: string;
  entityId?: string;
  tenantId?: string;
  before?: Prisma.InputJsonValue;
  after?: Prisma.InputJsonValue;
}): Promise<void> {
  await prisma.adminAuditLog.create({
    data: {
      tenantId: input.tenantId ?? null,
      actorAdminId: input.actor.id,
      actorName: input.actor.name,
      action: input.action,
      entityType: input.entityType,
      entityId: input.entityId ?? null,
      before: input.before ?? undefined,
      after: input.after ?? undefined,
    },
  });
}
