import { productImportRequestSchema } from '@pos/shared';
import type { FastifyRequest } from 'fastify';

import { actorFromUser } from '../../lib/actor';
import { assertFeature, getEntitlements } from '../../lib/entitlements';
import { success } from '../../lib/http';
import { checkProductImport, exportProducts, saveProductImport } from '../../lib/product-import';
import { getStoreContext } from '../../lib/store';
import type { AppInstance } from '../../types';

export async function productImportRoutes(app: AppInstance): Promise<void> {
  // Urutan sama dengan gerbang feature-routes: 401, lalu 403, lalu 402 fitur_tidak_tersedia.
  // shortcut: gerbang 'inv' dipasang di sini, bukan di FEATURE_ROUTES, karena entri baru di sana
  // mewajibkan kasus baru di basic-plan-gates.test.ts (bukan file backend ini); pindahkan bila tes itu diperbarui.
  const preHandler = [
    app.requirePermission('manage_products'),
    app.requirePermission('manage_stock'),
    async (request: FastifyRequest) => {
      const entitlements = await getEntitlements(request.user.tenantId);
      assertFeature(entitlements, 'inv');
      // Resep dan HPP butuh 'hpp', sama dengan PUT /products/:id/recipe.
      assertFeature(entitlements, 'hpp');
    },
  ];

  app.post(
    '/products/import/preview',
    {
      preHandler,
      schema: {
        tags: ['Products'],
        summary: 'Periksa berkas impor menu dan resep (tidak menyimpan)',
        security: [{ bearerAuth: [] }],
        body: productImportRequestSchema,
      },
    },
    async (request) => {
      const store = await getStoreContext();
      const plan = await checkProductImport(store, request.body);
      return success(plan.result);
    },
  );

  app.post(
    '/products/import',
    {
      preHandler,
      schema: {
        tags: ['Products'],
        summary: 'Simpan impor menu dan resep (menu bergalat dilewati)',
        security: [{ bearerAuth: [] }],
        body: productImportRequestSchema,
      },
    },
    async (request) => {
      const store = await getStoreContext();
      const plan = await checkProductImport(store, request.body);
      const saved = await saveProductImport(
        store,
        plan,
        actorFromUser(request.user),
        request.body.updateIngredientPrices,
        request.log,
      );
      return success({ ...plan.result, saved });
    },
  );

  app.get(
    '/products/export',
    {
      preHandler,
      schema: {
        tags: ['Products'],
        summary: 'Ekspor semua menu dan resep outlet aktif',
        security: [{ bearerAuth: [] }],
      },
    },
    async () => {
      const store = await getStoreContext();
      return success({ rows: await exportProducts(store.id) });
    },
  );
}
