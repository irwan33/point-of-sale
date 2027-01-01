import type { Prisma } from '@pos/db';

export const storeInclude = {
  settings: true,
  receiptSetting: true,
  hours: { orderBy: { dayOfWeek: 'asc' } },
  holidays: { orderBy: { date: 'asc' } },
} satisfies Prisma.StoreInclude;

export type StoreWithConfig = Prisma.StoreGetPayload<{ include: typeof storeInclude }>;

export const productInclude = {
  category: true,
  extraCategories: { select: { categoryId: true, category: { select: { id: true, name: true, sortOrder: true } } } },
  channels: true,
  recipeItems: {
    include: {
      ingredient: true,
    },
  },
  productModifiers: {
    include: {
      modifier: {
        include: {
          group: true,
          effects: {
            include: {
              ingredient: true,
              replacesIngredient: true,
            },
          },
        },
      },
    },
  },
} satisfies Prisma.ProductInclude;

export type ProductWithRelations = Prisma.ProductGetPayload<{
  include: typeof productInclude;
}>;

export const orderInclude = {
  table: true,
  tableSession: true,
  items: {
    include: {
      modifiers: { orderBy: { sortOrder: 'asc' } },
    },
    orderBy: { createdAt: 'asc' },
  },
  ingredientLines: {
    include: {
      ingredient: true,
    },
    orderBy: { createdAt: 'asc' },
  },
  payments: {
    orderBy: { createdAt: 'asc' },
  },
  statusHistory: {
    orderBy: { createdAt: 'asc' },
  },
} satisfies Prisma.OrderInclude;

export type OrderWithRelations = Prisma.OrderGetPayload<{ include: typeof orderInclude }>;

export const tableInclude = {
  tokens: {
    where: { revokedAt: null },
    orderBy: { createdAt: 'desc' },
    take: 1,
  },
  sessions: {
    where: { status: 'OPEN' },
    orderBy: { startedAt: 'desc' },
    take: 1,
  },
  serviceRequests: {
    where: { status: 'PENDING' },
    orderBy: { createdAt: 'asc' },
  },
  orders: {
    where: { status: { not: 'CANCELLED' } },
    orderBy: { createdAt: 'asc' },
  },
} satisfies Prisma.TableInclude;

export type TableWithRelations = Prisma.TableGetPayload<{ include: typeof tableInclude }>;

export const ingredientInclude = {
  units: { orderBy: { name: 'asc' } },
} satisfies Prisma.IngredientInclude;

export type IngredientWithUnits = Prisma.IngredientGetPayload<{
  include: typeof ingredientInclude;
}>;

export const tenantInclude = {
  subscription: {
    include: {
      plan: {
        include: {
          features: {
            include: { feature: true },
          },
        },
      },
    },
  },
  staff: {
    where: { role: 'OWNER' },
    select: { id: true, setupTokenHash: true, setupTokenExpiresAt: true },
  },
} satisfies Prisma.TenantInclude;

export type TenantWithSubscription = Prisma.TenantGetPayload<{
  include: typeof tenantInclude;
}>;
