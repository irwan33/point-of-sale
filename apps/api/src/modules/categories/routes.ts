import {
  categoryIdParamSchema,
  categoryListQuerySchema,
  createCategorySchema,
  updateCategorySchema,
} from '@pos/shared';

import { actorFromUser } from '../../lib/actor';
import { writeAudit } from '../../lib/audit';
import { conflict, notFound } from '../../lib/errors';
import { success } from '../../lib/http';
import { prisma } from '../../lib/prisma';
import { getStoreContext } from '../../lib/store';
import type { AppInstance } from '../../types';

function serializeCategory(category: {
  id: string;
  name: string;
  sortOrder: number;
  productCount?: number;
}) {
  return {
    id: category.id,
    name: category.name,
    sortOrder: category.sortOrder,
    productCount: category.productCount ?? 0,
  };
}

export async function categoryRoutes(app: AppInstance): Promise<void> {
  app.get(
    '/categories',
    {
      preHandler: [app.authenticate],
      schema: {
        tags: ['Categories'],
        summary: 'Daftar kategori',
        security: [{ bearerAuth: [] }],
        querystring: categoryListQuerySchema,
      },
    },
    async (request) => {
      const store = await getStoreContext();
      const { page, limit, q } = request.query;

      const where = {
        storeId: store.id,
        ...(q ? { name: { contains: q, mode: 'insensitive' as const } } : {}),
      };

      const [total, categories] = await Promise.all([
        prisma.category.count({ where }),
        prisma.category.findMany({
          where,
          orderBy: [{ sortOrder: 'asc' }, { name: 'asc' }],
          skip: (page - 1) * limit,
          take: limit,
          include: {
            _count: {
              select: { products: true },
            },
          },
        }),
      ]);

      return success(
        categories.map((category) =>
          serializeCategory({
            id: category.id,
            name: category.name,
            sortOrder: category.sortOrder,
            productCount: category._count.products,
          }),
        ),
        {
          page,
          limit,
          total,
          totalPages: total === 0 ? 0 : Math.ceil(total / limit),
        },
      );
    },
  );

  app.post(
    '/categories',
    {
      preHandler: [app.requirePermission('manage_products')],
      schema: {
        tags: ['Categories'],
        summary: 'Tambah kategori',
        security: [{ bearerAuth: [] }],
        body: createCategorySchema,
      },
    },
    async (request) => {
      const store = await getStoreContext();
      const existing = await prisma.category.findFirst({
        where: { storeId: store.id, name: request.body.name },
        select: { id: true },
      });
      if (existing) throw conflict('Kategori dengan nama ini sudah ada.');

      const category = await prisma.category.create({
        data: {
          tenantId: store.tenantId,
          storeId: store.id,
          name: request.body.name,
          sortOrder: request.body.sortOrder,
        },
      });

      await writeAudit(
        actorFromUser(request.user),
        `Kategori ${category.name} ditambahkan`,
        'category',
        category.id,
      );

      return success(serializeCategory(category));
    },
  );

  app.patch(
    '/categories/:id',
    {
      preHandler: [app.requirePermission('manage_products')],
      schema: {
        tags: ['Categories'],
        summary: 'Ubah kategori',
        security: [{ bearerAuth: [] }],
        params: categoryIdParamSchema,
        body: updateCategorySchema,
      },
    },
    async (request) => {
      const store = await getStoreContext();
      const existing = await prisma.category.findFirst({
        where: { id: request.params.id, storeId: store.id },
      });

      if (!existing) {
        throw notFound('Kategori tidak ditemukan.');
      }

      const category = await prisma.category.update({
        where: { id: existing.id },
        data: request.body,
      });

      await writeAudit(
        actorFromUser(request.user),
        `Kategori ${category.name} diubah`,
        'category',
        category.id,
      );

      return success(serializeCategory(category));
    },
  );

  app.delete(
    '/categories/:id',
    {
      preHandler: [app.requirePermission('manage_products')],
      schema: {
        tags: ['Categories'],
        summary: 'Hapus kategori',
        security: [{ bearerAuth: [] }],
        params: categoryIdParamSchema,
      },
    },
    async (request) => {
      const store = await getStoreContext();
      const category = await prisma.category.findFirst({
        where: { id: request.params.id, storeId: store.id },
      });

      if (!category) {
        throw notFound('Kategori tidak ditemukan.');
      }

      await prisma.category.delete({ where: { id: category.id } });
      await writeAudit(
        actorFromUser(request.user),
        `Kategori ${category.name} dihapus`,
        'category',
        category.id,
      );

      return success({ id: category.id });
    },
  );
}
