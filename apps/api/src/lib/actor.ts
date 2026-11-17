import type { AuditActor, JwtPayload } from '../types';

export function actorFromUser(user: JwtPayload): AuditActor {
  return {
    id: user.sub,
    name: user.name,
    tenantId: user.tenantId,
    storeId: user.storeId,
  };
}
