import {
  categoryIdParamSchema,
  categoryListQuerySchema,
  createCategorySchema,
  reorderCategoriesSchema,
  updateCategorySchema,
} from '@pos/shared';

import { actorFromUser } from '../../lib/actor';
import { writeAudit } from '../../lib/audit';
import { badRequest, conflict, notFound } from '../../lib/errors';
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
        ...(q ? { name: { contains: q } } : {}),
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
              select: { products: true, extraProducts: true },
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
            productCount: category._count.products + category._count.extraProducts,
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

  app.put(
    '/categories/order',
    {
      preHandler: [app.requirePermission('manage_products')],
      schema: {
        tags: ['Categories'],
        summary: 'Simpan urutan seluruh kategori',
        security: [{ bearerAuth: [] }],
        body: reorderCategoriesSchema,
      },
    },
    async (request) => {
      const store = await getStoreContext();
      const { ids } = request.body;
      await prisma.$transaction(async (tx) => {
        const stored = await tx.category.findMany({ where: { storeId: store.id }, select: { id: true } });
        const known = new Set(stored.map((c) => c.id));
        if (ids.length !== known.size || new Set(ids).size !== ids.length || ids.some((id) => !known.has(id))) {
          throw badRequest('Daftar urutan harus memuat semua kategori toko tepat satu kali.');
        }
        for (const [index, id] of ids.entries()) {
          await tx.category.updateMany({ where: { id, storeId: store.id }, data: { sortOrder: index } });
        }
      });
      await writeAudit(actorFromUser(request.user), 'Urutan kategori diubah', 'category', store.id);
      return success({ ids });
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

      // Kategori baru masuk paling atas: satu di bawah yang terkecil (boleh negatif; simpan urutan menulis ulang 0,1,2,...).
      const first = await prisma.category.aggregate({ where: { storeId: store.id }, _min: { sortOrder: true } });
      const category = await prisma.category.create({
        data: {
          tenantId: store.tenantId,
          storeId: store.id,
          name: request.body.name,
          sortOrder: request.body.sortOrder ?? (first._min.sortOrder === null ? 0 : first._min.sortOrder - 1),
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

      if (request.body.name !== undefined) {
        const twin = await prisma.category.findFirst({
          where: { storeId: store.id, name: request.body.name, NOT: { id: existing.id } },
          select: { id: true },
        });
        if (twin) throw conflict('Kategori dengan nama ini sudah ada.');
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

      const [active, inactive] = await Promise.all([
        prisma.product.count({ where: { isActive: true, OR: [{ categoryId: category.id }, { extraCategories: { some: { categoryId: category.id } } }] } }),
        prisma.product.count({ where: { isActive: false, OR: [{ categoryId: category.id }, { extraCategories: { some: { categoryId: category.id } } }] } }),
      ]);
      if (active + inactive > 0) {
        throw conflict(`Kategori ${category.name} masih berisi ${active + inactive} menu.`, { total: active + inactive, active, inactive });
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
