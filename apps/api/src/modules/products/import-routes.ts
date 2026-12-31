import {
  PRODUCT_IMPORT_BASIC_FILE_IN_EXPERT,
  PRODUCT_IMPORT_BASIC_ONLY_KEYS,
  PRODUCT_IMPORT_EXPERT_FILE_IN_BASIC,
  PRODUCT_IMPORT_EXPERT_ONLY_KEYS,
  productImportBasicRequestSchema,
  productImportRequestSchema,
  roleCan,
} from '@pos/shared';
import type { FastifyRequest } from 'fastify';

import { actorFromUser } from '../../lib/actor';
import { assertFeature, getEntitlements } from '../../lib/entitlements';
import { badRequest, forbidden } from '../../lib/errors';
import { success } from '../../lib/http';
import {
  REPLACE_ALL_BLOCKED,
  checkProductImport,
  checkProductImportBasic,
  exportProducts,
  exportProductsBasic,
  saveProductImport,
  saveProductImportBasic,
} from '../../lib/product-import';
import { getStoreContext } from '../../lib/store';
import type { AppInstance } from '../../types';

export async function productImportRoutes(app: AppInstance): Promise<void> {
  // Urutan sama dengan gerbang feature-routes: 401, lalu 403, lalu 402 fitur_tidak_tersedia.
  // shortcut: gerbang 'inv' dipasang di sini, bukan di FEATURE_ROUTES, karena entri baru di sana
  // mewajibkan kasus baru di basic-plan-gates.test.ts (bukan file backend ini); pindahkan bila tes itu diperbarui.
  // Mode dari paket tenant, bukan dari kiriman peramban: tanpa 'inv' = Basic (P-008), selain itu Expert (P-007).
  // Paket dibaca sekali di preHandler lalu dipakai handler, supaya izin dan mode tidak bisa berbeda dalam satu permintaan.
  const basicMode = new WeakMap<FastifyRequest, boolean>();
  const isBasic = (request: FastifyRequest) => basicMode.get(request) === true;
  const preHandler = [
    app.requirePermission('manage_products'),
    async (request: FastifyRequest) => {
      const entitlements = await getEntitlements(request.user.tenantId);
      basicMode.set(request, !entitlements.features.inv);
      if (!entitlements.features.inv) return; // Basic: cukup manage_products, tanpa bahan.
      if (!roleCan(request.user.role, 'manage_stock')) throw forbidden('Peran Anda tidak memiliki izin untuk aksi ini.');
      assertFeature(entitlements, 'inv');
      // Resep dan HPP butuh 'hpp', sama dengan PUT /products/:id/recipe.
      assertFeature(entitlements, 'hpp');
    },
  ];

  /** Muatan berkas paket lain ditolak seluruhnya dengan pesan jelas sebelum validasi rinci. */
  const hasKey = (body: unknown, keys: readonly string[]) => {
    const rows = (body as { rows?: unknown } | null)?.rows;
    return (
      (typeof body === 'object' && body !== null && keys.some((key) => key in body)) ||
      (Array.isArray(rows) && rows.some((row) => typeof row === 'object' && row !== null && keys.some((key) => key in row)))
    );
  };
  const parse = (basic: boolean, body: unknown) => {
    if (basic) {
      if (hasKey(body, PRODUCT_IMPORT_EXPERT_ONLY_KEYS)) throw badRequest(PRODUCT_IMPORT_EXPERT_FILE_IN_BASIC);
      return { basic: true as const, body: productImportBasicRequestSchema.parse(body) };
    }
    if (hasKey(body, PRODUCT_IMPORT_BASIC_ONLY_KEYS)) throw badRequest(PRODUCT_IMPORT_BASIC_FILE_IN_EXPERT);
    return { basic: false as const, body: productImportRequestSchema.parse(body) };
  };

  app.post(
    '/products/import/preview',
    {
      preHandler,
      schema: {
        tags: ['Products'],
        summary: 'Periksa berkas impor menu (Basic, atau Expert dengan resep); tidak menyimpan',
        security: [{ bearerAuth: [] }],
      },
    },
    async (request) => {
      const store = await getStoreContext();
      const input = parse(isBasic(request), request.body);
      if (input.basic) return success((await checkProductImportBasic(store, input.body)).result);
      return success((await checkProductImport(store, input.body)).result);
    },
  );

  app.post(
    '/products/import',
    {
      preHandler,
      schema: {
        tags: ['Products'],
        summary: 'Simpan impor menu (Basic, atau Expert dengan resep); menu bergalat dilewati',
        security: [{ bearerAuth: [] }],
      },
    },
    async (request) => {
      const store = await getStoreContext();
      const input = parse(isBasic(request), request.body);
      if (input.basic) {
        // Periksa ulang dengan data saat ini; hasil pratinjau tidak dipercaya.
        const plan = await checkProductImportBasic(store, input.body);
        if (input.body.replaceAll && plan.result.issues.some((issue) => issue.level === 'ERROR')) throw badRequest(REPLACE_ALL_BLOCKED);
        const saved = await saveProductImportBasic(store, plan, actorFromUser(request.user), request.log);
        return success({ ...plan.result, saved });
      }
      const plan = await checkProductImport(store, input.body);
      if (input.body.replaceAll && plan.result.issues.some((issue) => issue.level === 'ERROR')) throw badRequest(REPLACE_ALL_BLOCKED);
      const saved = await saveProductImport(
        store,
        plan,
        actorFromUser(request.user),
        input.body.updateIngredientPrices,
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
        summary: 'Ekspor semua menu outlet aktif (Basic: satu baris per menu; Expert: per bahan resep)',
        security: [{ bearerAuth: [] }],
      },
    },
    async (request) => {
      const store = await getStoreContext();
      if (isBasic(request)) return success({ rows: await exportProductsBasic(store.id) });
      return success({ rows: await exportProducts(store.id) });
    },
  );
}
