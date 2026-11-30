import type {
  FastifyBaseLogger,
  FastifyInstance,
  RawReplyDefaultExpression,
  RawRequestDefaultExpression,
  RawServerDefault,
} from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';

export type AppInstance = FastifyInstance<
  RawServerDefault,
  RawRequestDefaultExpression<RawServerDefault>,
  RawReplyDefaultExpression<RawServerDefault>,
  FastifyBaseLogger,
  ZodTypeProvider
>;

export interface JwtPayload {
  sub: string;
  tenantId: string;
  storeId: string;
  name: string;
  role: 'OWNER' | 'MANAGER' | 'CASHIER' | 'KITCHEN';
  sv: number;
}

export interface AdminJwtPayload {
  sub: string;
  role: 'ADMIN' | 'FINANCE' | 'SUPPORT';
  type: 'admin';
}

export interface AdminContext {
  id: string;
  email: string;
  name: string;
  role: 'ADMIN' | 'FINANCE' | 'SUPPORT';
}

export interface AuditActor {
  id?: string;
  name: string;
  tenantId: string;
  storeId: string;
}
