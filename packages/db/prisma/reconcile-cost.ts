import { PrismaClient } from '@prisma/client';

import { writeIngredientCost } from '../src/ingredient-cost';

const prisma = new PrismaClient();
const apply = process.argv.includes('--apply');

async function main(): Promise<void> {
  const ingredients = await prisma.ingredient.findMany({
    include: {
      store: { select: { id: true } },
    },
  });

  const movements = await prisma.stockMovement.findMany({
    where: {
      isPhysical: true,
      type: {
        in: [
          'OPENING',
          'OPENING_BALANCE',
          'PURCHASE',
          'CONSUMPTION',
          'WASTE',
          'ADJUSTMENT',
          'REVERSAL',
        ],
      },
    },
    orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
    select: { ingredientId: true, quantity: true, unitCost: true },
  });

  const byIngredient = new Map<string, typeof movements>();
  for (const movement of movements) {
    const list = byIngredient.get(movement.ingredientId) ?? [];
    list.push(movement);
    byIngredient.set(movement.ingredientId, list);
  }

  for (const ingredient of ingredients) {
    const state = { quantity: 0, value: 0 };
    const fallback = Number(ingredient.costPerBaseUnit);
    let average = fallback;

    for (const movement of byIngredient.get(ingredient.id) ?? []) {
      const quantity = Number(movement.quantity);
      const averageCost = state.quantity > 0 ? state.value / state.quantity : 0;
      if (quantity >= 0) {
        const unitCost = movement.unitCost === null ? fallback : Number(movement.unitCost);
        state.quantity += quantity;
        state.value += quantity * unitCost;
      } else {
        const outgoing = Math.abs(quantity);
        const unitCost = movement.unitCost === null ? averageCost : Number(movement.unitCost);
        state.quantity = Math.max(0, state.quantity - outgoing);
        state.value = Math.max(0, state.value - outgoing * unitCost);
      }
      average = state.quantity > 0 ? state.value / state.quantity : average;
    }

    const replayed = Math.round(average * 10_000) / 10_000;
    const difference = Math.round((replayed - fallback) * 10_000) / 10_000;
    process.stdout.write(
      `${ingredient.name}\tstored=${fallback}\treplayed=${replayed}\tdifference=${difference}\n`,
    );

    if (apply && Math.abs(difference) > 0.0001) {
      await writeIngredientCost({
        client: prisma,
        ingredient: {
          id: ingredient.id,
          tenantId: ingredient.tenantId,
          storeId: ingredient.store.id,
          name: ingredient.name,
        },
        oldCost: fallback,
        newCost: replayed,
        source: 'RECONCILE_COST',
        reason: 'Rekonsiliasi biaya bahan dari replay stock movement',
        actor: { staffId: null, name: 'Sistem' },
      });
    }
  }

  process.stdout.write(apply ? 'Koreksi diterapkan.\n' : 'Dry-run. Gunakan --apply untuk menulis.\n');
}

main()
  .then(async () => prisma.$disconnect())
  .catch(async (error) => {
    console.error(error);
    await prisma.$disconnect();
    process.exit(1);
  });
