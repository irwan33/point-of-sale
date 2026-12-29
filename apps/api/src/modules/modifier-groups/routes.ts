import type { Prisma } from '@pos/db';
import {
  createModifierGroupSchema,
  modifierGroupIdParamSchema,
  modifierGroupMembersSchema,
  updateModifierGroupSchema,
  type ModifierGroupResponse,
} from '@pos/shared';

import { actorFromUser } from '../../lib/actor';
import { writeAudit } from '../../lib/audit';
import { badRequest, notFound } from '../../lib/errors';
import { success } from '../../lib/http';
import { prisma } from '../../lib/prisma';
import { numberValue } from '../../lib/serialization';
import { getStoreContext } from '../../lib/store';
import type { AppInstance } from '../../types';

const groupInclude = {
  modifiers: { orderBy: [{ sortOrder: 'asc' }, { name: 'asc' }] },
} satisfies Prisma.ModifierGroupInclude;

type GroupWithModifiers = Prisma.ModifierGroupGetPayload<{ include: typeof groupInclude }>;

function serializeGroup(group: GroupWithModifiers): ModifierGroupResponse {
  return {
    id: group.id,
    name: group.name,
    minSelect: group.minSelect,
    maxSelect: group.maxSelect,
    sortOrder: group.sortOrder,
    isActive: group.isActive,
    modifiers: group.modifiers.map((modifier) => ({
      id: modifier.id,
      name: modifier.name,
      price: numberValue(modifier.price),
      isActive: modifier.isActive,
      sortOrder: modifier.sortOrder,
    })),
    createdAt: group.createdAt.toISOString(),
    updatedAt: group.updatedAt.toISOString(),
  };
}

/** Nama grup unik per outlet (@@unique([storeId, name])); 400 sesuai P-010a kriteria 1. */
export async function assertGroupNameFree(storeId: string, name: string, exceptId?: string): Promise<void> {
  const taken = await prisma.modifierGroup.findFirst({
    where: { storeId, name, ...(exceptId ? { id: { not: exceptId } } : {}) },
    select: { id: true },
  });
  if (taken) throw badRequest('Nama grup sudah dipakai.');
}

async function findGroup(storeId: string, id: string): Promise<GroupWithModifiers> {
  const group = await prisma.modifierGroup.findFirst({ where: { id, storeId }, include: groupInclude });
  if (!group) throw notFound('Grup pilihan tidak ditemukan.');
  return group;
}

const ruleText = (group: { minSelect: number; maxSelect: number }) => `min ${group.minSelect} maks ${group.maxSelect}`;

export async function modifierGroupRoutes(app: AppInstance): Promise<void> {
  app.get(
    '/modifier-groups',
    {
      preHandler: [app.authenticate],
      schema: { tags: ['Modifiers'], summary: 'Daftar grup pilihan', security: [{ bearerAuth: [] }] },
    },
    async () => {
      const store = await getStoreContext();
      const groups = await prisma.modifierGroup.findMany({
        where: { storeId: store.id },
        include: groupInclude,
        orderBy: [{ sortOrder: 'asc' }, { name: 'asc' }],
      });
      return success(groups.map(serializeGroup));
    },
  );

  app.post(
    '/modifier-groups',
    {
      preHandler: [app.requirePermission('manage_products')],
      schema: {
        tags: ['Modifiers'],
        summary: 'Tambah grup pilihan',
        security: [{ bearerAuth: [] }],
        body: createModifierGroupSchema,
      },
    },
    async (request) => {
      const store = await getStoreContext();
      await assertGroupNameFree(store.id, request.body.name);
      const group = await prisma.modifierGroup.create({
        data: { tenantId: store.tenantId, storeId: store.id, ...request.body },
        include: groupInclude,
      });
      await writeAudit(
        actorFromUser(request.user),
        `Grup pilihan ${group.name} ditambahkan (${ruleText(group)})`,
        'modifier_group',
        group.id,
      );
      return success(serializeGroup(group));
    },
  );

  app.patch(
    '/modifier-groups/:id',
    {
      preHandler: [app.requirePermission('manage_products')],
      schema: {
        tags: ['Modifiers'],
        summary: 'Ubah grup pilihan',
        security: [{ bearerAuth: [] }],
        params: modifierGroupIdParamSchema,
        body: updateModifierGroupSchema,
      },
    },
    async (request) => {
      const store = await getStoreContext();
      const existing = await findGroup(store.id, request.params.id);
      const body = request.body;
      // Skema hanya bisa membandingkan bila keduanya dikirim; di sini dibandingkan dengan nilai tersimpan.
      if ((body.minSelect ?? existing.minSelect) > (body.maxSelect ?? existing.maxSelect)) {
        throw badRequest('Minimal tidak boleh lebih besar dari maksimal');
      }
      if (body.name !== undefined && body.name !== existing.name) {
        await assertGroupNameFree(store.id, body.name, existing.id);
      }
      const group = await prisma.modifierGroup.update({
        where: { id: existing.id },
        data: body,
        include: groupInclude,
      });
      const changes = [
        existing.name !== group.name ? `nama ${existing.name} menjadi ${group.name}` : null,
        ruleText(existing) !== ruleText(group) ? `${ruleText(existing)} menjadi ${ruleText(group)}` : null,
        existing.sortOrder !== group.sortOrder ? `urutan ${existing.sortOrder} menjadi ${group.sortOrder}` : null,
        existing.isActive !== group.isActive ? (group.isActive ? 'diaktifkan' : 'dinonaktifkan') : null,
      ].filter(Boolean);
      await writeAudit(
        actorFromUser(request.user),
        `Grup pilihan ${group.name} diubah${changes.length > 0 ? `: ${changes.join(', ')}` : ''}`,
        'modifier_group',
        group.id,
        {
          nameOld: existing.name,
          nameNew: group.name,
          minOld: existing.minSelect,
          minNew: group.minSelect,
          maxOld: existing.maxSelect,
          maxNew: group.maxSelect,
        },
      );
      return success(serializeGroup(group));
    },
  );

  app.put(
    '/modifier-groups/:id/modifiers',
    {
      preHandler: [app.requirePermission('manage_products')],
      schema: {
        tags: ['Modifiers'],
        summary: 'Atur isi dan urutan pilihan grup',
        security: [{ bearerAuth: [] }],
        params: modifierGroupIdParamSchema,
        body: modifierGroupMembersSchema,
      },
    },
    async (request) => {
      const store = await getStoreContext();
      const existing = await findGroup(store.id, request.params.id);
      const ids = request.body.modifierIds;
      if (new Set(ids).size !== ids.length) throw badRequest('Pilihan tidak boleh kembar.');
      const found = await prisma.modifier.count({ where: { storeId: store.id, id: { in: ids } } });
      if (found !== ids.length) throw badRequest('Sebagian pilihan tidak ditemukan.');

      const group = await prisma.$transaction(async (tx) => {
        await tx.modifier.updateMany({
          where: { storeId: store.id, groupId: existing.id, id: { notIn: ids } },
          data: { groupId: null },
        });
        for (const [index, id] of ids.entries()) {
          await tx.modifier.update({ where: { id }, data: { groupId: existing.id, sortOrder: index } });
        }
        return tx.modifierGroup.findUniqueOrThrow({ where: { id: existing.id }, include: groupInclude });
      });

      await writeAudit(
        actorFromUser(request.user),
        `Isi grup pilihan ${group.name} diatur: ${group.modifiers.map((modifier) => modifier.name).join(', ') || 'kosong'}`,
        'modifier_group',
        group.id,
        {
          before: existing.modifiers.map((modifier) => modifier.id),
          after: group.modifiers.map((modifier) => modifier.id),
        },
      );
      return success(serializeGroup(group));
    },
  );

  app.delete(
    '/modifier-groups/:id',
    {
      preHandler: [app.requirePermission('manage_products')],
      schema: {
        tags: ['Modifiers'],
        summary: 'Hapus grup pilihan kosong',
        security: [{ bearerAuth: [] }],
        params: modifierGroupIdParamSchema,
      },
    },
    async (request) => {
      const store = await getStoreContext();
      const group = await findGroup(store.id, request.params.id);
      // Syarat "kosong" ikut di query hapus agar pilihan yang baru dipindah ke grup ini tidak lepas diam-diam.
      const deleted = await prisma.modifierGroup.deleteMany({ where: { id: group.id, modifiers: { none: {} } } });
      if (deleted.count === 0) throw badRequest('Pindahkan pilihan dulu');
      await writeAudit(actorFromUser(request.user), `Grup pilihan ${group.name} dihapus`, 'modifier_group', group.id);
      return success({ id: group.id });
    },
  );
}
