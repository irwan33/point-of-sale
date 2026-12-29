import type { Prisma } from '@pos/db';
import {
  createModifierSchema,
  modifierIdParamSchema,
  modifierListQuerySchema,
  updateModifierSchema,
  type ModifierEffectInput,
} from '@pos/shared';

import { actorFromUser } from '../../lib/actor';
import { writeAudit } from '../../lib/audit';
import { badRequest, conflict, notFound } from '../../lib/errors';
import { success } from '../../lib/http';
import { prisma } from '../../lib/prisma';
import { numberValue } from '../../lib/serialization';
import { getStoreContext } from '../../lib/store';
import type { AppInstance } from '../../types';

type ModifierWithEffects = Prisma.ModifierGetPayload<{
  include: {
    effects: {
      include: {
        ingredient: true;
        replacesIngredient: true;
      };
    };
  };
}>;

function serializeModifier(modifier: ModifierWithEffects) {
  return {
    id: modifier.id,
    name: modifier.name,
    price: numberValue(modifier.price),
    isActive: modifier.isActive,
    groupId: modifier.groupId,
    sortOrder: modifier.sortOrder,
    effects: modifier.effects.map((effect) => ({
      id: effect.id,
      mode: effect.mode,
      quantity: numberValue(effect.quantity),
      ingredientId: effect.ingredientId,
      ingredientName: effect.ingredient.name,
      replacesIngredientId: effect.replacesIngredientId,
      replacesIngredientName: effect.replacesIngredient?.name ?? null,
    })),
    createdAt: modifier.createdAt.toISOString(),
    updatedAt: modifier.updatedAt.toISOString(),
  };
}

async function validateEffectIngredients(
  storeId: string,
  effects: readonly ModifierEffectInput[],
): Promise<void> {
  const ingredientIds = [
    ...new Set(
      effects.flatMap((effect) =>
        effect.replacesIngredientId
          ? [effect.ingredientId, effect.replacesIngredientId]
          : [effect.ingredientId],
      ),
    ),
  ];

  if (ingredientIds.length === 0) {
    return;
  }

  const count = await prisma.ingredient.count({
    where: {
      storeId,
      id: { in: ingredientIds },
    },
  });

  if (count !== ingredientIds.length) {
    throw badRequest('Sebagian bahan untuk modifier tidak ditemukan.');
  }
}

/** Grup harus milik outlet yang sama (id outlet/tenant lain = tidak ditemukan, tanpa bocoran). */
export async function assertGroupInStore(storeId: string, groupId: string | null | undefined): Promise<void> {
  if (!groupId) return;
  const group = await prisma.modifierGroup.findFirst({ where: { id: groupId, storeId }, select: { id: true } });
  if (!group) throw badRequest('Grup pilihan tidak ditemukan.');
}

/** Nama tambahan unik per outlet (schema @@unique([storeId, name])); pesan jelas sebelum basis data menolak. */
export async function assertNameFree(storeId: string, name: string, exceptId?: string): Promise<void> {
  const taken = await prisma.modifier.findFirst({
    where: { storeId, name, ...(exceptId ? { id: { not: exceptId } } : {}) },
    select: { id: true },
  });
  if (taken) throw conflict('Nama tambahan sudah dipakai.');
}

export async function modifierRoutes(app: AppInstance): Promise<void> {
  app.get(
    '/modifiers',
    {
      preHandler: [app.authenticate],
      schema: {
        tags: ['Modifiers'],
        summary: 'Daftar modifier',
        security: [{ bearerAuth: [] }],
        querystring: modifierListQuerySchema,
      },
    },
    async (request) => {
      const store = await getStoreContext();
      const { page, limit, q, active } = request.query;

      const where = {
        storeId: store.id,
        ...(active === undefined ? {} : { isActive: active }),
        ...(q ? { name: { contains: q } } : {}),
      };

      const [total, modifiers] = await Promise.all([
        prisma.modifier.count({ where }),
        prisma.modifier.findMany({
          where,
          include: {
            effects: {
              include: { ingredient: true, replacesIngredient: true },
            },
          },
          orderBy: { name: 'asc' },
          skip: (page - 1) * limit,
          take: limit,
        }),
      ]);

      return success(modifiers.map(serializeModifier), {
        page,
        limit,
        total,
        totalPages: total === 0 ? 0 : Math.ceil(total / limit),
      });
    },
  );

  app.get(
    '/modifiers/:id',
    {
      preHandler: [app.authenticate],
      schema: {
        tags: ['Modifiers'],
        summary: 'Detail modifier',
        security: [{ bearerAuth: [] }],
        params: modifierIdParamSchema,
      },
    },
    async (request) => {
      const store = await getStoreContext();
      const modifier = await prisma.modifier.findFirst({
        where: { id: request.params.id, storeId: store.id },
        include: {
          effects: {
            include: { ingredient: true, replacesIngredient: true },
          },
        },
      });

      if (!modifier) {
        throw notFound('Modifier tidak ditemukan.');
      }

      return success(serializeModifier(modifier));
    },
  );

  app.post(
    '/modifiers',
    {
      preHandler: [app.requirePermission('manage_products')],
      schema: {
        tags: ['Modifiers'],
        summary: 'Tambah modifier',
        security: [{ bearerAuth: [] }],
        body: createModifierSchema,
      },
    },
    async (request) => {
      const store = await getStoreContext();
      await validateEffectIngredients(store.id, request.body.effects);
      await assertNameFree(store.id, request.body.name);
      await assertGroupInStore(store.id, request.body.groupId);

      const modifier = await prisma.modifier.create({
        data: {
          tenantId: store.tenantId,
          storeId: store.id,
          name: request.body.name,
          price: request.body.price,
          isActive: request.body.isActive,
          groupId: request.body.groupId ?? null,
          sortOrder: request.body.sortOrder,
          ...(request.body.effects.length > 0
            ? {
                effects: {
                  create: request.body.effects.map((effect) => ({
                    tenantId: store.tenantId,
                    ingredientId: effect.ingredientId,
                    mode: effect.mode,
                    quantity: effect.quantity,
                    replacesIngredientId: effect.replacesIngredientId ?? null,
                  })),
                },
              }
            : {}),
        },
        include: {
          effects: {
            include: { ingredient: true, replacesIngredient: true },
          },
        },
      });

      await writeAudit(
        actorFromUser(request.user),
        `Modifier ${modifier.name} ditambahkan`,
        'modifier',
        modifier.id,
      );

      return success(serializeModifier(modifier));
    },
  );

  app.patch(
    '/modifiers/:id',
    {
      preHandler: [app.requirePermission('manage_products')],
      schema: {
        tags: ['Modifiers'],
        summary: 'Ubah modifier',
        security: [{ bearerAuth: [] }],
        params: modifierIdParamSchema,
        body: updateModifierSchema,
      },
    },
    async (request) => {
      const store = await getStoreContext();
      const existing = await prisma.modifier.findFirst({
        where: { id: request.params.id, storeId: store.id },
      });

      if (!existing) {
        throw notFound('Modifier tidak ditemukan.');
      }

      if (request.body.name !== undefined && request.body.name !== existing.name) {
        await assertNameFree(store.id, request.body.name, existing.id);
      }

      if (request.body.effects) {
        await validateEffectIngredients(store.id, request.body.effects);
      }
      await assertGroupInStore(store.id, request.body.groupId);

      const modifier = await prisma.$transaction(async (tx) => {
        if (request.body.effects) {
          await tx.modifierEffect.deleteMany({ where: { modifierId: existing.id } });
        }

        return tx.modifier.update({
          where: { id: existing.id },
          data: {
            ...(request.body.name !== undefined ? { name: request.body.name } : {}),
            ...(request.body.price !== undefined ? { price: request.body.price } : {}),
            ...(request.body.isActive !== undefined ? { isActive: request.body.isActive } : {}),
            ...(request.body.groupId !== undefined ? { groupId: request.body.groupId } : {}),
            ...(request.body.sortOrder !== undefined ? { sortOrder: request.body.sortOrder } : {}),
            ...(request.body.effects
              ? {
                  effects: {
                    create: request.body.effects.map((effect) => ({
                      tenantId: store.tenantId,
                      ingredientId: effect.ingredientId,
                      mode: effect.mode,
                      quantity: effect.quantity,
                      replacesIngredientId: effect.replacesIngredientId ?? null,
                    })),
                  },
                }
              : {}),
          },
          include: {
            effects: {
              include: { ingredient: true, replacesIngredient: true },
            },
          },
        });
      });

      const oldPrice = numberValue(existing.price);
      const newPrice = numberValue(modifier.price);
      const changes = [
        existing.name !== modifier.name ? `nama ${existing.name} menjadi ${modifier.name}` : null,
        oldPrice !== newPrice ? `harga ${oldPrice} menjadi ${newPrice}` : null,
        existing.isActive !== modifier.isActive ? (modifier.isActive ? 'diaktifkan' : 'dinonaktifkan') : null,
        existing.groupId !== modifier.groupId ? (modifier.groupId ? 'dipindah ke grup lain' : 'dilepas dari grup') : null,
        existing.sortOrder !== modifier.sortOrder ? `urutan ${existing.sortOrder} menjadi ${modifier.sortOrder}` : null,
      ].filter(Boolean);
      await writeAudit(
        actorFromUser(request.user),
        `Modifier ${modifier.name} diubah${changes.length > 0 ? `: ${changes.join(', ')}` : ''}`,
        'modifier',
        modifier.id,
        {
          nameOld: existing.name,
          nameNew: modifier.name,
          priceOld: oldPrice,
          priceNew: newPrice,
          groupIdOld: existing.groupId,
          groupIdNew: modifier.groupId,
        },
      );

      return success(serializeModifier(modifier));
    },
  );

  app.delete(
    '/modifiers/:id',
    {
      preHandler: [app.requirePermission('manage_products')],
      schema: {
        tags: ['Modifiers'],
        summary: 'Nonaktifkan modifier',
        security: [{ bearerAuth: [] }],
        params: modifierIdParamSchema,
      },
    },
    async (request) => {
      const store = await getStoreContext();
      const modifier = await prisma.modifier.findFirst({
        where: { id: request.params.id, storeId: store.id },
      });

      if (!modifier) {
        throw notFound('Modifier tidak ditemukan.');
      }

      const updated = await prisma.modifier.update({
        where: { id: modifier.id },
        data: { isActive: false },
        include: {
          effects: {
            include: { ingredient: true, replacesIngredient: true },
          },
        },
      });

      await writeAudit(
        actorFromUser(request.user),
        `Modifier ${updated.name} dinonaktifkan`,
        'modifier',
        updated.id,
      );

      return success(serializeModifier(updated));
    },
  );
}
