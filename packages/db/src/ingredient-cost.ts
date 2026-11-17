import type { Prisma, PrismaClient } from '@prisma/client';

export type IngredientCostDb = Prisma.TransactionClient | PrismaClient;

export interface IngredientCostIdentity {
  id: string;
  tenantId: string;
  storeId: string;
  name: string;
}

export interface IngredientCostActor {
  staffId?: string | null;
  name: string;
}

export interface IngredientCostAudit {
  source: string;
  reason: string;
  actor: IngredientCostActor;
}

export interface CreateIngredientWithCostInput extends IngredientCostAudit {
  client: IngredientCostDb;
  data: Omit<Prisma.IngredientUncheckedCreateInput, 'costPerBaseUnit'>;
  costPerBaseUnit: number;
}

export interface WriteIngredientCostInput extends IngredientCostAudit {
  client: IngredientCostDb;
  ingredient: IngredientCostIdentity;
  oldCost: number;
  newCost: number;
  data?: Omit<Prisma.IngredientUncheckedUpdateInput, 'costPerBaseUnit'>;
}

async function auditCostWrite(
  client: IngredientCostDb,
  ingredient: IngredientCostIdentity,
  oldCost: number | null,
  newCost: number,
  audit: IngredientCostAudit,
): Promise<void> {
  await client.auditLog.create({
    data: {
      tenantId: ingredient.tenantId,
      storeId: ingredient.storeId,
      actorStaffId: audit.actor.staffId ?? null,
      actorName: audit.actor.name,
      action: `Mengubah biaya bahan ${ingredient.name}`,
      entityType: 'ingredient',
      entityId: ingredient.id,
      metadata: {
        ingredientName: ingredient.name,
        oldCost,
        newCost,
        source: audit.source,
        reason: audit.reason,
      },
    },
  });
}

export async function createIngredientWithCost({
  client,
  data,
  costPerBaseUnit,
  source,
  reason,
  actor,
}: CreateIngredientWithCostInput): Promise<Prisma.IngredientGetPayload<object>> {
  const ingredient = await client.ingredient.create({
    data: { ...data, costPerBaseUnit },
  });

  await auditCostWrite(
    client,
    ingredient,
    null,
    costPerBaseUnit,
    { source, reason, actor },
  );

  return ingredient;
}

export async function writeIngredientCost({
  client,
  ingredient,
  oldCost,
  newCost,
  data,
  source,
  reason,
  actor,
}: WriteIngredientCostInput): Promise<Prisma.IngredientGetPayload<object>> {
  const updated = await client.ingredient.update({
    where: { id: ingredient.id },
    data: { ...data, costPerBaseUnit: newCost },
  });

  if (Math.abs(oldCost - newCost) > 0.0001) {
    await auditCostWrite(
      client,
      ingredient,
      oldCost,
      newCost,
      { source, reason, actor },
    );
  }

  return updated;
}
