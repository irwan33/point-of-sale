import {
  PRODUCT_CHANNELS,
  createProductSchema,
  productChannelsSchema,
  productIdParamSchema,
  productListQuerySchema,
  productModifierGroupCreateSchema,
  productModifierGroupParamSchema,
  productModifierLinkSchema,
  productModifierOptionCreateSchema,
  recipeSchema,
  updateProductSchema,
} from '@pos/shared';

import { z } from 'zod';

import { actorFromUser } from '../../lib/actor';
import { writeAudit } from '../../lib/audit';
import { serializeProduct, serializeProductForPlan, whyProductNotReady } from '../../lib/catalog';
import { assertFeature, assertUsageLimitTx, getEntitlements } from '../../lib/entitlements';
import { badRequest, conflict, notFound } from '../../lib/errors';
import { paginateArray, success } from '../../lib/http';
import { Prisma, prisma } from '../../lib/prisma';
import { productInclude, type ProductWithRelations } from '../../lib/query-types';
import { getStoreContext } from '../../lib/store';
import { readProductImage, storeProductImage } from '../../lib/storage';
import { withTenantLimitLock } from '../../lib/transaction';
import type { AppInstance } from '../../types';
import { assertGroupNameFree } from '../modifier-groups/routes';
import { assertGroupInStore, assertNameFree } from '../modifiers/routes';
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

/** Pemasangan hanya menambah (P-012a): tautan yang sudah ada dilewati, tautan lain tidak disentuh. */
async function linkModifiers(
  tx: Prisma.TransactionClient,
  tenantId: string,
  productId: string,
  modifierIds: readonly string[],
): Promise<ProductWithRelations> {
  await tx.productModifier.createMany({
    data: modifierIds.map((modifierId) => ({ tenantId, productId, modifierId })),
    skipDuplicates: true,
  });
  return tx.product.findUniqueOrThrow({ where: { id: productId }, include: productInclude });
}

/** Nama kembar karena simpan bersamaan lolos dari pemeriksaan awal; batasan unik menolak, pesannya tetap jelas. */
function uniqueNameError(error: unknown): unknown {
  if (!(error instanceof Prisma.PrismaClientKnownRequestError) || error.code !== 'P2002') return error;
  return String(error.meta?.target ?? '').includes('modifier_groups')
    ? badRequest('Nama grup sudah dipakai.')
    : conflict('Nama tambahan sudah dipakai.');
}

const rupiah = (value: number) => `Rp${value.toLocaleString('id-ID')}`;

async function assertCategory(storeId: string, categoryId: string): Promise<void> {
  const category = await prisma.category.findFirst({
    where: { id: categoryId, storeId },
    select: { id: true },
  });

  if (!category) {
    throw badRequest('Kategori produk tidak ditemukan.');
  }
}

/** Kategori tambahan: unik, bukan kategori utama, dan semuanya milik toko ini. */
async function cleanExtraCategories(storeId: string, ids: readonly string[], primaryId: string): Promise<string[]> {
  const unique = [...new Set(ids)].filter((id) => id !== primaryId);
  if (unique.length === 0) return [];
  const found = await prisma.category.count({ where: { storeId, id: { in: unique } } });
  if (found !== unique.length) {
    throw badRequest('Kategori produk tidak ditemukan.');
  }
  return unique;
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
          ...(categoryId
            ? { OR: [{ categoryId }, { extraCategories: { some: { categoryId } } }] }
            : {}),
          ...(q
            ? {
                AND: [{ OR: [{ name: { contains: q } }, { description: { contains: q } }] }],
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
      const extraIds = await cleanExtraCategories(store.id, request.body.extraCategoryIds, request.body.categoryId);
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
            ...(extraIds.length > 0
              ? { extraCategories: { create: extraIds.map((categoryId) => ({ categoryId, tenantId: store.tenantId })) } }
              : {}),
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
      const { extraCategoryIds, ...productData } = request.body;
      // Kategori utama berubah atau daftar tambahan dikirim: daftar tambahan ditulis ulang tanpa kategori utama.
      const newExtras =
        extraCategoryIds !== undefined || request.body.categoryId
          ? await cleanExtraCategories(
              store.id,
              extraCategoryIds ?? existing.extraCategories.map((item) => item.categoryId),
              request.body.categoryId ?? existing.categoryId,
            )
          : null;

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

        if (newExtras) {
          await tx.productCategory.deleteMany({ where: { productId: existing.id } });
          await tx.productCategory.createMany({
            data: newExtras.map((categoryId) => ({ productId: existing.id, categoryId, tenantId: store.tenantId })),
          });
        }
        return tx.product.update({
          where: { id: existing.id },
          data: productData,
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

  app.delete(
    '/products/:id/permanent',
    {
      preHandler: [app.requirePermission('manage_products')],
      schema: {
        tags: ['Products'],
        summary: 'Hapus permanen satu produk; riwayat pesanan tetap (nama dan harga tersimpan di barisnya)',
        security: [{ bearerAuth: [] }],
        params: productIdParamSchema,
      },
    },
    async (request) => {
      const store = await getStoreContext();
      const existing = await loadProduct(store.id, request.params.id);
      await prisma.product.delete({ where: { id: existing.id } });
      await writeAudit(actorFromUser(request.user), `Produk ${existing.name} dihapus permanen`, 'product', existing.id);
      return success({ id: existing.id, name: existing.name });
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

  app.post(
    '/products/:id/modifier-groups',
    {
      preHandler: [app.requirePermission('manage_products')],
      schema: {
        tags: ['Products'],
        summary: 'Buat grup pilihan baru dan pasang ke produk (satu transaksi)',
        security: [{ bearerAuth: [] }],
        params: productIdParamSchema,
        body: productModifierGroupCreateSchema,
      },
    },
    async (request) => {
      const store = await getStoreContext();
      const existing = await loadProduct(store.id, request.params.id);
      const { options, ...rule } = request.body;
      await assertGroupNameFree(store.id, rule.name);
      for (const option of options) await assertNameFree(store.id, option.name);

      const result = await prisma
        .$transaction(async (tx) => {
          // Grup baru di urutan terakhir: formulir ada di bawah daftar, jadi hasilnya muncul di tempat yang sama.
          const last = await tx.modifierGroup.aggregate({ where: { storeId: store.id }, _max: { sortOrder: true } });
          const group = await tx.modifierGroup.create({
            data: { tenantId: store.tenantId, storeId: store.id, ...rule, sortOrder: (last._max.sortOrder ?? -1) + 1 },
          });
          const ids: string[] = [];
          for (const [index, option] of options.entries()) {
            const modifier = await tx.modifier.create({
              data: { tenantId: store.tenantId, storeId: store.id, ...option, groupId: group.id, sortOrder: index },
              select: { id: true },
            });
            ids.push(modifier.id);
          }
          return { group, product: await linkModifiers(tx, store.tenantId, existing.id, ids) };
        })
        .catch((error: unknown) => {
          throw uniqueNameError(error);
        });

      const { group, product } = result;
      await writeAudit(
        actorFromUser(request.user),
        `Grup pilihan ${group.name} (min ${group.minSelect} maks ${group.maxSelect}) dibuat dan dipasang ke ${product.name}: ${options
          .map((option) => `${option.name} ${rupiah(option.price)}`)
          .join(', ')}`,
        'modifier_group',
        group.id,
        { productId: product.id, productName: product.name, minSelect: group.minSelect, maxSelect: group.maxSelect, options },
      );
      return success(serializeProductForPlan(product, (await getEntitlements(store.tenantId)).features));
    },
  );

  app.post(
    '/products/:id/modifier-groups/:groupId',
    {
      preHandler: [app.requirePermission('manage_products')],
      schema: {
        tags: ['Products'],
        summary: 'Pasang grup pilihan yang sudah ada ke produk (hanya menambah)',
        security: [{ bearerAuth: [] }],
        params: productModifierGroupParamSchema,
      },
    },
    async (request) => {
      const store = await getStoreContext();
      const existing = await loadProduct(store.id, request.params.id);
      const group = await prisma.modifierGroup.findFirst({
        where: { id: request.params.groupId, storeId: store.id, isActive: true },
        include: { modifiers: { where: { isActive: true }, select: { id: true, name: true } } },
      });
      if (!group) throw badRequest('Grup pilihan tidak ditemukan.');
      if (group.modifiers.length === 0) throw badRequest('Grup ini belum punya pilihan aktif.');

      const product = await prisma.$transaction((tx) =>
        linkModifiers(tx, store.tenantId, existing.id, group.modifiers.map((modifier) => modifier.id)),
      );

      await writeAudit(
        actorFromUser(request.user),
        `Grup pilihan ${group.name} (min ${group.minSelect} maks ${group.maxSelect}) dipasang ke ${product.name}`,
        'product',
        product.id,
        { groupId: group.id, groupName: group.name, modifierIds: group.modifiers.map((modifier) => modifier.id) },
      );
      return success(serializeProductForPlan(product, (await getEntitlements(store.tenantId)).features));
    },
  );

  app.post(
    '/products/:id/modifier-options',
    {
      preHandler: [app.requirePermission('manage_products')],
      schema: {
        tags: ['Products'],
        summary: 'Tambah satu pilihan dan pasang ke produk ini saja',
        security: [{ bearerAuth: [] }],
        params: productIdParamSchema,
        body: productModifierOptionCreateSchema,
      },
    },
    async (request) => {
      const store = await getStoreContext();
      const existing = await loadProduct(store.id, request.params.id);
      const { name, price } = request.body;
      const groupId = request.body.groupId ?? null;
      await assertGroupInStore(store.id, groupId);
      await assertNameFree(store.id, name);

      const { modifierId, product } = await prisma
        .$transaction(async (tx) => {
          const last = await tx.modifier.aggregate({
            where: { storeId: store.id, groupId },
            _max: { sortOrder: true },
          });
          const modifier = await tx.modifier.create({
            data: {
              tenantId: store.tenantId,
              storeId: store.id,
              name,
              price,
              groupId,
              sortOrder: (last._max.sortOrder ?? -1) + 1,
            },
            select: { id: true },
          });
          return { modifierId: modifier.id, product: await linkModifiers(tx, store.tenantId, existing.id, [modifier.id]) };
        })
        .catch((error: unknown) => {
          throw uniqueNameError(error);
        });

      const group = product.productModifiers.find(({ modifier }) => modifier.id === modifierId)?.modifier.group;
      await writeAudit(
        actorFromUser(request.user),
        `Pilihan ${name} ${rupiah(price)} ditambahkan${group ? ` ke grup ${group.name}` : ''} dan dipasang ke ${product.name}`,
        'modifier',
        modifierId,
        { productId: product.id, productName: product.name, groupId, price },
      );
      return success(serializeProductForPlan(product, (await getEntitlements(store.tenantId)).features));
    },
  );

  app.post(
    '/products/:id/modifiers',
    {
      preHandler: [app.requirePermission('manage_products')],
      schema: {
        tags: ['Products'],
        summary: 'Pasang tambahan yang sudah ada ke produk (hanya menambah)',
        security: [{ bearerAuth: [] }],
        params: productIdParamSchema,
        body: productModifierLinkSchema,
      },
    },
    async (request) => {
      const store = await getStoreContext();
      const existing = await loadProduct(store.id, request.params.id);
      const modifierIds = [...new Set(request.body.modifierIds)];
      if (modifierIds.length === 0) throw badRequest('Pilih minimal satu tambahan.');
      const modifiers = await prisma.modifier.findMany({
        where: { storeId: store.id, id: { in: modifierIds }, isActive: true },
        select: { name: true },
      });
      if (modifiers.length !== modifierIds.length) throw badRequest('Sebagian modifier tidak ditemukan.');

      const product = await prisma.$transaction((tx) => linkModifiers(tx, store.tenantId, existing.id, modifierIds));

      await writeAudit(
        actorFromUser(request.user),
        `Tambahan dipasang ke ${product.name}: ${modifiers.map((modifier) => modifier.name).join(', ')}`,
        'product',
        product.id,
        { modifierIds },
      );
      return success(serializeProductForPlan(product, (await getEntitlements(store.tenantId)).features));
    },
  );
}
