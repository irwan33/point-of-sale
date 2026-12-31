import {
  changePinSchema,
  addStaffEmailSchema,
  createStaffSchema,
  setStaffStatusSchema,
  staffIdParamSchema,
  staffListQuerySchema,
  updateStaffSchema,
} from '@pos/shared';

import { linkStaffEmail, sendAccountAccessNotice } from '../../lib/account-links';
import { actorFromUser } from '../../lib/actor';
import { writeAudit } from '../../lib/audit';
import { conflict, forbidden, notFound } from '../../lib/errors';
import { assertUsageLimitTx } from '../../lib/entitlements';
import { success } from '../../lib/http';
import { hashPin } from '../../lib/password';
import { prisma, prismaAdmin, type Prisma } from '../../lib/prisma';
import { serializeStaff } from '../../lib/serialization';
import { getStoreContext } from '../../lib/store';
import { withTenantLimitLock } from '../../lib/transaction';
import type { AppInstance } from '../../types';

async function revokeStaffRefreshTokens(staffId: string): Promise<void> {
  await prisma.refreshToken.updateMany({
    where: { type: 'STAFF', userId: staffId, revokedAt: null },
    data: { revokedAt: new Date() },
  });
}

async function assertOwnerSafety(
  client: Prisma.TransactionClient,
  staffId: string,
  storeId: string,
  currentUserId: string,
  nextRole: 'OWNER' | 'MANAGER' | 'CASHIER' | 'KITCHEN' | undefined,
  nextActive: boolean | undefined,
): Promise<void> {
  if (staffId === currentUserId && nextActive === false) {
    throw conflict('Anda tidak dapat menonaktifkan akun yang sedang dipakai.');
  }

  const staff = await client.staff.findFirst({
    where: { id: staffId, storeId },
  });

  if (!staff) {
    throw notFound('Staf tidak ditemukan.');
  }

  const losesOwnerRole = staff.role === 'OWNER' && nextRole !== undefined && nextRole !== 'OWNER';
  const becomesInactive = staff.role === 'OWNER' && nextActive === false;

  if (losesOwnerRole || becomesInactive) {
    const remainingOwners = await client.staff.count({
      where: {
        tenantId: staff.tenantId,
        role: 'OWNER',
        isActive: true,
        id: { not: staff.id },
      },
    });

    if (remainingOwners === 0) {
      throw conflict('Minimal satu Owner harus tetap aktif.');
    }
  }
}

export async function staffRoutes(app: AppInstance): Promise<void> {
  app.get(
    '/staff',
    {
      preHandler: [app.requirePermission('manage_staff')],
      schema: {
        tags: ['Staff'],
        summary: 'Daftar staf',
        security: [{ bearerAuth: [] }],
        querystring: staffListQuerySchema,
      },
    },
    async (request) => {
      const store = await getStoreContext();
      const { page, limit, role, active, q } = request.query;
      const where = {
        storeId: store.id,
        ...(role ? { role } : {}),
        ...(active === undefined ? {} : { isActive: active }),
        ...(q ? { name: { contains: q } } : {}),
      };

      const [total, staff] = await Promise.all([
        prisma.staff.count({ where }),
        prisma.staff.findMany({
          where,
          orderBy: [{ role: 'asc' }, { name: 'asc' }],
          skip: (page - 1) * limit,
          take: limit,
        }),
      ]);

      return success(staff.map(serializeStaff), {
        page,
        limit,
        total,
        totalPages: total === 0 ? 0 : Math.ceil(total / limit),
      });
    },
  );

  app.post(
    '/staff',
    {
      preHandler: [app.requirePermission('manage_staff')],
      schema: {
        tags: ['Staff'],
        summary: 'Tambah staf',
        security: [{ bearerAuth: [] }],
        body: createStaffSchema,
      },
    },
    async (request) => {
      const store = await getStoreContext();
      const email = request.body.email;
      // Email untuk manajer hanya oleh pemilik; untuk kasir dan dapur oleh pemilik atau manajer (izin manage_staff).
      if (email && request.body.role === 'MANAGER' && request.user.role !== 'OWNER') {
        throw forbidden('Hanya pemilik yang dapat membuat akun manajer dengan email.');
      }
      const pinHash = await hashPin(request.body.pin);
      const staff = await withTenantLimitLock(store.tenantId, async (tx) => {
        await assertUsageLimitTx(tx, store.tenantId, 'staff', 1, 'create');
        const created = await tx.staff.create({
          data: {
            tenantId: store.tenantId,
            storeId: store.id,
            name: request.body.name,
            role: request.body.role,
            pinHash,
            isActive: true,
            mustChangePin: true,
            pinUpdatedAt: null,
          },
        });
        if (email) await linkStaffEmail(tx, { tenantId: store.tenantId, staffId: created.id, email, name: created.name });
        return created;
      });
      if (email) {
        const tenant = await prismaAdmin.tenant.findUniqueOrThrow({ where: { id: store.tenantId }, select: { name: true } });
        await sendAccountAccessNotice({ email, tenantName: tenant.name, role: request.body.role });
      }

      await writeAudit(
        actorFromUser(request.user),
        `Staf baru ${staff.name} ditambahkan`,
        'staff',
        staff.id,
      );

      return success(serializeStaff(staff));
    },
  );

  app.post(
    '/staff/:id/email',
    {
      preHandler: [app.requirePermission('manage_staff')],
      schema: {
        tags: ['Staff'],
        summary: 'Tautkan email login ke staf; staf mengatur password sendiri lewat kode',
        security: [{ bearerAuth: [] }],
        params: staffIdParamSchema,
        body: addStaffEmailSchema,
      },
    },
    async (request) => {
      const store = await getStoreContext();
      const target = await prisma.staff.findFirst({ where: { id: request.params.id, storeId: store.id } });
      if (!target) throw notFound('Staf tidak ditemukan.');
      if (target.role === 'OWNER' || (target.role === 'MANAGER' && request.user.role !== 'OWNER')) {
        throw forbidden('Email login staf ini hanya dapat diatur oleh pemilik.');
      }
      const { email } = request.body;
      await prismaAdmin.$transaction(async (tx) => {
        if (await tx.staffIdentity.findFirst({ where: { staffId: target.id } })) {
          throw conflict('Staf ini sudah punya email login.');
        }
        await linkStaffEmail(tx, { tenantId: store.tenantId, staffId: target.id, email, name: target.name });
      });
      const tenant = await prismaAdmin.tenant.findUniqueOrThrow({ where: { id: store.tenantId }, select: { name: true } });
      await sendAccountAccessNotice({ email, tenantName: tenant.name, role: target.role });
      await writeAudit(actorFromUser(request.user), `Email login staf ${target.name} ditambahkan`, 'staff', target.id);
      return success({ linked: true });
    },
  );

  app.patch(
    '/staff/:id',
    {
      preHandler: [app.requirePermission('manage_staff')],
      schema: {
        tags: ['Staff'],
        summary: 'Ubah data staf',
        security: [{ bearerAuth: [] }],
        params: staffIdParamSchema,
        body: updateStaffSchema,
      },
    },
    async (request) => {
      const store = await getStoreContext();

      let revokeSessions = false;
      const staff = await withTenantLimitLock(store.tenantId, async (tx) => {
        await assertOwnerSafety(tx, request.params.id, store.id, request.user.sub, request.body.role, request.body.isActive);
        const current = await tx.staff.findFirst({
          where: { id: request.params.id, storeId: store.id },
          select: { isActive: true, role: true },
        });

        if (!current) {
          throw notFound('Staf tidak ditemukan.');
        }

        if (request.body.isActive === true && !current.isActive) {
          await assertUsageLimitTx(tx, store.tenantId, 'staff', 1, 'reactivate');
        }

        const roleChanged = request.body.role !== undefined && request.body.role !== current.role;
        const deactivated = request.body.isActive === false && current.isActive;
        revokeSessions = roleChanged || deactivated;
        return tx.staff.update({
          where: { id: request.params.id },
          data: {
            ...request.body,
            ...(roleChanged || deactivated ? { sessionVersion: { increment: 1 } } : {}),
          },
        });
      });

      if (revokeSessions) await revokeStaffRefreshTokens(staff.id);
      await writeAudit(
        actorFromUser(request.user),
        `Data staf ${staff.name} diubah`,
        'staff',
        staff.id,
      );

      return success(serializeStaff(staff));
    },
  );

  app.patch(
    '/staff/:id/status',
    {
      preHandler: [app.requirePermission('manage_staff')],
      schema: {
        tags: ['Staff'],
        summary: 'Aktifkan atau nonaktifkan staf',
        security: [{ bearerAuth: [] }],
        params: staffIdParamSchema,
        body: setStaffStatusSchema,
      },
    },
    async (request) => {
      const store = await getStoreContext();

      let revokeSessions = false;
      const staff = await withTenantLimitLock(store.tenantId, async (tx) => {
        await assertOwnerSafety(tx, request.params.id, store.id, request.user.sub, undefined, request.body.isActive);
        const current = await tx.staff.findFirst({
          where: { id: request.params.id, storeId: store.id },
          select: { isActive: true },
        });

        if (!current) {
          throw notFound('Staf tidak ditemukan.');
        }

        if (request.body.isActive && !current.isActive) {
          await assertUsageLimitTx(tx, store.tenantId, 'staff', 1, 'reactivate');
        }

        const deactivated = !request.body.isActive && current.isActive;
        revokeSessions = deactivated;
        return tx.staff.update({
          where: { id: request.params.id },
          data: {
            isActive: request.body.isActive,
            ...(deactivated ? { sessionVersion: { increment: 1 } } : {}),
          },
        });
      });

      if (revokeSessions) await revokeStaffRefreshTokens(staff.id);
      await writeAudit(
        actorFromUser(request.user),
        `Staf ${staff.name} ${staff.isActive ? 'diaktifkan' : 'dinonaktifkan'}`,
        'staff',
        staff.id,
      );

      return success(serializeStaff(staff));
    },
  );

  app.post(
    '/staff/:id/pin',
    {
      preHandler: [app.requirePermission('manage_staff')],
      schema: {
        tags: ['Staff'],
        summary: 'Ubah PIN staf',
        security: [{ bearerAuth: [] }],
        params: staffIdParamSchema,
        body: changePinSchema,
      },
    },
    async (request) => {
      const store = await getStoreContext();
      const staff = await prisma.staff.findFirst({
        where: { id: request.params.id, storeId: store.id },
      });

      if (!staff) {
        throw notFound('Staf tidak ditemukan.');
      }

      const pinHash = await hashPin(request.body.pin);
      const updated = await prisma.staff.update({
        where: { id: staff.id },
        data: { pinHash, sessionVersion: { increment: 1 } },
      });
      await revokeStaffRefreshTokens(staff.id);

      await writeAudit(
        actorFromUser(request.user),
        `PIN staf ${staff.name} diubah`,
        'staff',
        staff.id,
      );

      return success(serializeStaff(updated));
    },
  );
}
