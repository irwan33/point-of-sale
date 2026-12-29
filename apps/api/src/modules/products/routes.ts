import {
  PRODUCT_CHANNELS,
  createProductSchema,
  productChannelsSchema,
  productIdParamSchema,
  productListQuerySchema,
  productModifierLinkSchema,
  recipeSchema,
  updateProductSchema,
} from '@pos/shared';

import { z } from 'zod';

import { actorFromUser } from '../../lib/actor';
import { writeAudit } from '../../lib/audit';
import { serializeProduct, serializeProductForPlan, whyProductNotReady } from '../../lib/catalog';
import { assertFeature, assertUsageLimitTx, getEntitlements } from '../../lib/entitlements';
import { badRequest, notFound } from '../../lib/errors';
import { paginateArray, success } from '../../lib/http';
import { prisma } from '../../lib/prisma';
import { productInclude, type ProductWithRelations } from '../../lib/query-types';
import { getStoreContext } from '../../lib/store';
import { readProductImage, storeProductImage } from '../../lib/storage';
import { withTenantLimitLock } from '../../lib/transaction';
import type { AppInstance } from '../../types';
import { productImportRoutes } from './import-routes';

function withoutHpp<
  T extends {
    hpp: number | null;
    marginPercent: number | null;
    capacity: number | null;
    recipe: unknown[];
    limitingIngredient: unknown;
  },
>(product: T, canViewHpp: boolean): T {
  if (canViewHpp) {
    return product;
  }

  return {
    ...product,
    hpp: null,
    marginPercent: null,
    capacity: null,
    recipe: [],
    limitingIngredient: null,
  };
}

async function loadProduct(storeId: string, productId: string): Promise<ProductWithRelations> {
  const product = await prisma.product.findFirst({
    where: { id: productId, storeId },
    include: productInclude,
  });

  if (!product) {
    throw notFound('Produk tidak ditemukan.');
  }

  return product;
}

async function assertCategory(storeId: string, categoryId: string): Promise<void> {
  const category = await prisma.category.findFirst({
    where: { id: categoryId, storeId },
    select: { id: true },
  });

  if (!category) {
    throw badRequest('Kategori produk tidak ditemukan.');
  }
}

async function assertIngredients(storeId: string, ingredientIds: readonly string[]): Promise<void> {
  const uniqueIds = [...new Set(ingredientIds)];
  if (uniqueIds.length === 0) {
    return;
  }

  const count = await prisma.ingredient.count({
    where: {
      storeId,
      id: { in: uniqueIds },
    },
  });

  if (count !== uniqueIds.length) {
    throw badRequest('Sebagian bahan pada resep tidak ditemukan.');
  }
}

export async function productRoutes(app: AppInstance): Promise<void> {
  await productImportRoutes(app);

  app.get(
    '/products',
    {
      preHandler: [app.authenticate],
      schema: {
        tags: ['Products'],
        summary: 'Daftar produk dengan HPP dan kapasitas',
        security: [{ bearerAuth: [] }],
        querystring: productListQuerySchema,
      },
    },
    async (request) => {
      const store = await getStoreContext();
      const entitlements = await getEntitlements(store.tenantId);
      // BASIC (tanpa Inventori) melihat HPP manual; paket lain tanpa fitur hpp tetap tanpa HPP.
      const canViewHpp = entitlements.features.hpp || !entitlements.features.inv;
      const { page, limit, categoryId, channel, available, includeInactive, q } = request.query;

      const products = await prisma.product.findMany({
        where: {
          storeId: store.id,
          ...(includeInactive ? {} : { isActive: true }),
          ...(categoryId ? { categoryId } : {}),
          ...(q
            ? {
                OR: [
                  { name: { contains: q } },
                  { description: { contains: q } },
                ],
              }
            : {}),
        },
        include: productInclude,
        orderBy: [{ category: { sortOrder: 'asc' } }, { name: 'asc' }],
      });

      const serialized = products
        .map((product) => withoutHpp(serializeProductForPlan(product, entitlements.features), canViewHpp))
        .filter((product) => {
          if (channel && !product.publishedChannels[channel]) {
            return false;
          }

          if (available) {
            return !product.isTracked || (product.capacity ?? 0) > 0;
          }

          return true;
        });

      const result = paginateArray(serialized, page, limit);
      return success(result.items, result.meta);
    },
  );

  app.get(
    '/products/:id',
    {
      preHandler: [app.authenticate],
      schema: {
        tags: ['Products'],
        summary: 'Detail produk',
        security: [{ bearerAuth: [] }],
        params: productIdParamSchema,
      },
    },
    async (request) => {
      const store = await getStoreContext();
      const entitlements = await getEntitlements(store.tenantId);
      const product = await loadProduct(store.id, request.params.id);
      return success(
        withoutHpp(
          serializeProductForPlan(product, entitlements.features),
          entitlements.features.hpp || !entitlements.features.inv,
        ),
      );
    },
  );

  app.get(
    '/products/:id/hpp',
    {
      preHandler: [app.authenticate],
      schema: {
        tags: ['Products'],
        summary: 'HPP dan margin produk',
        security: [{ bearerAuth: [] }],
        params: productIdParamSchema,
      },
    },
    async (request) => {
      const store = await getStoreContext();
      const entitlements = await getEntitlements(store.tenantId);
      assertFeature(entitlements, 'hpp');
      const product = await loadProduct(store.id, request.params.id);
      const serialized = serializeProduct(product);
      return success({
        productId: serialized.id,
        price: serialized.price,
        hpp: serialized.hpp,
        marginPercent: serialized.marginPercent,
        stockStatus: serialized.stockStatus,
      });
    },
  );

  app.get(
    '/products/:id/capacity',
    {
      preHandler: [app.authenticate],
      schema: {
        tags: ['Products'],
        summary: 'Kapasitas produksi dan bahan pembatas',
        security: [{ bearerAuth: [] }],
        params: productIdParamSchema,
      },
    },
    async (request) => {
      const store = await getStoreContext();
      const entitlements = await getEntitlements(store.tenantId);
      assertFeature(entitlements, 'hpp');
      const product = await loadProduct(store.id, request.params.id);
      const serialized = serializeProduct(product);
      return success({
        productId: serialized.id,
        capacity: serialized.capacity,
        stockStatus: serialized.stockStatus,
        limitingIngredient: serialized.limitingIngredient,
        reason: whyProductNotReady(product),
      });
    },
  );

  app.post(
    '/products/images',
    {
      preHandler: [app.requirePermission('manage_products')],
      // Di atas batas 2 MB agar berkas kebesaran dijawab pesan yang jelas, bukan 413.
      bodyLimit: 3 * 1024 * 1024,
      schema: { tags: ['Products'], summary: 'Unggah gambar produk', security: [{ bearerAuth: [] }] },
    },
    async (request) => {
      if (!Buffer.isBuffer(request.body)) throw badRequest('Kirim gambar sebagai body biner (image/jpeg, image/png, atau image/webp).');
      return success({ imageUrl: await storeProductImage(request.user.tenantId, request.body) });
    },
  );

  app.get(
    '/media/products/:tenantId/:name',
    { schema: { tags: ['Products'], summary: 'Gambar produk (publik)', params: z.object({ tenantId: z.string(), name: z.string() }) } },
    async (request, reply) => {
      const image = await readProductImage(request.params.tenantId, request.params.name);
      if (!image) throw notFound('Gambar tidak ditemukan.');
      return reply
        .header('content-type', image.mimeType)
        .header('cache-control', 'public, max-age=31536000, immutable')
        .header('x-content-type-options', 'nosniff')
        .send(image.buffer);
    },
  );

  app.post(
    '/products',
    {
      preHandler: [app.requirePermission('manage_products')],
      schema: {
        tags: ['Products'],
        summary: 'Tambah produk',
        security: [{ bearerAuth: [] }],
        body: createProductSchema,
      },
    },
    async (request) => {
      const store = await getStoreContext();
      const entitlements = await getEntitlements(store.tenantId);
      if (request.body.recipe.length > 0) {
        assertFeature(entitlements, 'hpp');
      }
      // Paket tanpa Inventori: QTY jual adalah stok produk, wajib diisi saat membuat produk.
      if (!entitlements.features.inv && (request.body.stockQty ?? null) === null) {
        throw badRequest('QTY produk wajib diisi.');
      }
      await assertCategory(store.id, request.body.categoryId);
      await assertIngredients(
        store.id,
        request.body.recipe.map((item) => item.ingredientId),
      );

      const product = await withTenantLimitLock(store.tenantId, async (tx) => {
        await assertUsageLimitTx(tx, store.tenantId, 'products', 1, 'create');
        return tx.product.create({
          data: {
            tenantId: store.tenantId,
            storeId: store.id,
            categoryId: request.body.categoryId,
            name: request.body.name,
            description: request.body.description,
            price: request.body.price,
            imageUrl: request.body.imageUrl,
            isTracked: request.body.isTracked,
            costPrice: request.body.costPrice ?? null,
            stockQty: request.body.stockQty ?? null,
            isActive: true,
            ...(request.body.recipe.length > 0
              ? {
                  recipeItems: {
                    create: request.body.recipe.map((item) => ({
                      tenantId: store.tenantId,
                      ingredientId: item.ingredientId,
                      quantity: item.quantity,
                    })),
                  },
                }
              : {}),
            channels: {
              create: PRODUCT_CHANNELS.map((channel) => ({
                tenantId: store.tenantId,
                channel,
                isPublished: request.body.publishedChannels.includes(channel),
              })),
            },
          },
          include: productInclude,
        });
      });

      await writeAudit(
        actorFromUser(request.user),
        `Produk ${product.name} ditambahkan`,
        'product',
        product.id,
      );

      return success(serializeProductForPlan(product, (await getEntitlements(store.tenantId)).features));
    },
  );

  app.patch(
    '/products/:id',
    {
      preHandler: [app.requirePermission('manage_products')],
      schema: {
        tags: ['Products'],
        summary: 'Ubah produk',
        security: [{ bearerAuth: [] }],
        params: productIdParamSchema,
        body: updateProductSchema,
      },
    },
    async (request) => {
      const store = await getStoreContext();
      const existing = await loadProduct(store.id, request.params.id);

      if (request.body.categoryId) {
        await assertCategory(store.id, request.body.categoryId);
      }

      const product = await withTenantLimitLock(store.tenantId, async (tx) => {
        const current = await tx.product.findFirst({
          where: { id: existing.id, storeId: store.id },
          select: { isActive: true },
        });

        if (!current) {
          throw notFound('Produk tidak ditemukan.');
        }

        if (request.body.isActive === true && !current.isActive) {
          await assertUsageLimitTx(tx, store.tenantId, 'products', 1, 'reactivate');
        }

        return tx.product.update({
          where: { id: existing.id },
          data: request.body,
          include: productInclude,
        });
      });

      await writeAudit(
        actorFromUser(request.user),
        `Produk ${product.name} diubah`,
        'product',
        product.id,
      );

      return success(serializeProductForPlan(product, (await getEntitlements(store.tenantId)).features));
    },
  );

  app.delete(
    '/products/:id',
    {
      preHandler: [app.requirePermission('manage_products')],
      schema: {
        tags: ['Products'],
        summary: 'Nonaktifkan produk',
        security: [{ bearerAuth: [] }],
        params: productIdParamSchema,
      },
    },
    async (request) => {
      const store = await getStoreContext();
      const existing = await loadProduct(store.id, request.params.id);
      const product = await prisma.product.update({
        where: { id: existing.id },
        data: { isActive: false },
        include: productInclude,
      });

      await writeAudit(
        actorFromUser(request.user),
        `Produk ${product.name} dinonaktifkan`,
        'product',
        product.id,
      );

      return success(serializeProductForPlan(product, (await getEntitlements(store.tenantId)).features));
    },
  );

  app.put(
    '/products/:id/recipe',
    {
      preHandler: [app.requirePermission('manage_products')],
      schema: {
        tags: ['Products'],
        summary: 'Ganti resep produk',
        security: [{ bearerAuth: [] }],
        params: productIdParamSchema,
        body: recipeSchema,
      },
    },
    async (request) => {
      const store = await getStoreContext();
      const entitlements = await getEntitlements(store.tenantId);
      assertFeature(entitlements, 'hpp');
      const existing = await loadProduct(store.id, request.params.id);
      await assertIngredients(
        store.id,
        request.body.items.map((item) => item.ingredientId),
      );

      const product = await prisma.$transaction(async (tx) => {
        await tx.recipeItem.deleteMany({ where: { productId: existing.id } });

        await tx.product.update({
          where: { id: existing.id },
          data: { isTracked: request.body.isTracked },
        });

        if (request.body.items.length > 0) {
          await tx.recipeItem.createMany({
            data: request.body.items.map((item) => ({
              tenantId: store.tenantId,
              productId: existing.id,
              ingredientId: item.ingredientId,
              quantity: item.quantity,
            })),
          });
        }

        return tx.product.findUniqueOrThrow({
          where: { id: existing.id },
          include: productInclude,
        });
      });

      await writeAudit(
        actorFromUser(request.user),
        `Resep ${product.name} diubah`,
        'product',
        product.id,
      );

      return success(serializeProductForPlan(product, (await getEntitlements(store.tenantId)).features));
    },
  );

  app.patch(
    '/products/:id/channels',
    {
      preHandler: [app.requirePermission('manage_products')],
      schema: {
        tags: ['Products'],
        summary: 'Ubah publikasi kanal produk',
        security: [{ bearerAuth: [] }],
        params: productIdParamSchema,
        body: productChannelsSchema,
      },
    },
    async (request) => {
      const store = await getStoreContext();
      const existing = await loadProduct(store.id, request.params.id);

      const product = await prisma.$transaction(async (tx) => {
        for (const channel of PRODUCT_CHANNELS) {
          await tx.productChannelPublication.upsert({
            where: {
              productId_channel: {
                productId: existing.id,
                channel,
              },
            },
            update: {
              tenantId: store.tenantId,
              isPublished: request.body.channels.includes(channel),
            },
            create: {
              tenantId: store.tenantId,
              productId: existing.id,
              channel,
              isPublished: request.body.channels.includes(channel),
            },
          });
        }

        return tx.product.findUniqueOrThrow({
          where: { id: existing.id },
          include: productInclude,
        });
      });

      await writeAudit(
        actorFromUser(request.user),
        `Publikasi ${product.name} diubah`,
        'product',
        product.id,
      );

      return success(serializeProductForPlan(product, (await getEntitlements(store.tenantId)).features));
    },
  );

  app.put(
    '/products/:id/modifiers',
    {
      preHandler: [app.requirePermission('manage_products')],
      schema: {
        tags: ['Products'],
        summary: 'Ganti modifier produk',
        security: [{ bearerAuth: [] }],
        params: productIdParamSchema,
        body: productModifierLinkSchema,
      },
    },
    async (request) => {
      const store = await getStoreContext();
      const existing = await loadProduct(store.id, request.params.id);
      const modifierIds = [...new Set(request.body.modifierIds)];

      if (modifierIds.length > 0) {
        const count = await prisma.modifier.count({
          where: { storeId: store.id, id: { in: modifierIds } },
        });

        if (count !== modifierIds.length) {
          throw badRequest('Sebagian modifier tidak ditemukan.');
        }
      }

      const product = await prisma.$transaction(async (tx) => {
        await tx.productModifier.deleteMany({ where: { productId: existing.id } });

        if (modifierIds.length > 0) {
          await tx.productModifier.createMany({
            data: modifierIds.map((modifierId) => ({
              tenantId: store.tenantId,
              productId: existing.id,
              modifierId,
            })),
          });
        }

        return tx.product.findUniqueOrThrow({
          where: { id: existing.id },
          include: productInclude,
        });
      });

      await writeAudit(
        actorFromUser(request.user),
        `Modifier ${product.name} diubah`,
        'product',
        product.id,
      );

      return success(serializeProductForPlan(product, (await getEntitlements(store.tenantId)).features));
    },
  );
}
