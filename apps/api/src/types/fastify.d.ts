import type { FastifyReply, FastifyRequest as FastifyRequestType } from 'fastify';

import type { StaffPermission } from '@pos/shared';

import type { AdminContext, JwtPayload } from '../types';

declare module 'fastify' {
  interface FastifyInstance {
    authenticate: (request: FastifyRequestType, reply: FastifyReply) => Promise<void>;
    requirePermission: (
      permission: StaffPermission,
    ) => (request: FastifyRequestType, reply: FastifyReply) => Promise<void>;
    authenticateAdmin: (request: FastifyRequestType, reply: FastifyReply) => Promise<void>;
    requireAdminRole: (
      roles?: Array<'ADMIN' | 'FINANCE' | 'SUPPORT'>,
    ) => (request: FastifyRequestType, reply: FastifyReply) => Promise<void>;
  }

  interface FastifyRequest {
    admin: AdminContext;
  }
}

declare module '@fastify/jwt' {
  interface FastifyJWT {
    payload: JwtPayload;
    user: JwtPayload;
  }
}
