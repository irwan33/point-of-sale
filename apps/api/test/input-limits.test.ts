import {
  createIngredientSchema,
  createModifierSchema,
  createOrderSchema,
  createProductSchema,
  productChannelsSchema,
  productModifierLinkSchema,
  publicCreateOrderSchema,
  recipeSchema,
  serveTableRequestsSchema,
  updatePlanFeaturesSchema,
} from '@pos/shared';
import { describe, expect, it } from 'vitest';
import type { ZodTypeAny } from 'zod';

import { buildApp } from '../src/app';

const id = '00000000-0000-4000-8000-000000000001';
const line = { productId: id, quantity: 1 };

function tooBig(schema: ZodTypeAny, value: unknown, path: string): boolean {
  const result = schema.safeParse(value);
  return (
    !result.success &&
    result.error.issues.some((issue) => issue.code === 'too_big' && issue.path.join('.') === path)
  );
}

describe('batas input klien', () => {
  it('menolak array dan koleksi yang melebihi batas', () => {
    expect(tooBig(serveTableRequestsSchema, { requestIds: Array(101).fill(id) }, 'requestIds')).toBe(true);
    expect(
      tooBig(
        createProductSchema,
        { name: 'Produk', categoryId: id, price: 1000, publishedChannels: Array(4).fill('POS') },
        'publishedChannels',
      ),
    ).toBe(true);
    expect(
      tooBig(createProductSchema, { name: 'Produk', categoryId: id, price: 1000, recipe: Array(101).fill({ ingredientId: id, quantity: 1 }) }, 'recipe'),
    ).toBe(true);
    expect(tooBig(recipeSchema, { isTracked: true, items: Array(101).fill({ ingredientId: id, quantity: 1 }) }, 'items')).toBe(true);
    expect(tooBig(productChannelsSchema, { channels: Array(4).fill('POS') }, 'channels')).toBe(true);
    expect(tooBig(productModifierLinkSchema, { modifierIds: Array(101).fill(id) }, 'modifierIds')).toBe(true);
    expect(tooBig(createModifierSchema, { name: 'Modifier', effects: Array(51).fill({ mode: 'ADD', ingredientId: id, quantity: 1 }) }, 'effects')).toBe(true);
    expect(tooBig(createIngredientSchema, { name: 'Bahan', baseUnit: 'g', purchaseUnits: Array(21).fill({ name: 'kg', conversionFactor: 1000 }) }, 'purchaseUnits')).toBe(true);
    expect(tooBig(publicCreateOrderSchema, { idempotencyKey: 'a'.repeat(32), channel: 'TABLE_QR', tableToken: '12345678', lines: Array(101).fill(line) }, 'lines')).toBe(true);
    expect(tooBig(createOrderSchema, { idempotencyKey: 'a'.repeat(32), channel: 'POS', type: 'TAKEAWAY', lines: Array(101).fill(line) }, 'lines')).toBe(true);
    expect(tooBig(updatePlanFeaturesSchema, { features: Array(101).fill('POS') }, 'features')).toBe(true);
  });

  it('menolak body JSON yang melebihi batas Fastify', async () => {
    const app = await buildApp();
    const response = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/staff/login',
      headers: { host: 'kopisore.localhost', 'content-type': 'application/json' },
      payload: JSON.stringify({ staffId: id, pin: '1234', padding: 'a'.repeat(2_600_000) }),
    });
    expect(response.statusCode).toBe(413);
    await app.close();
  });
});
