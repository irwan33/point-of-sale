import { planIdParamSchema, updatePlanFeaturesSchema, updatePlanSchema } from '@pos/shared';

import { writeAdminAudit } from '../../../lib/admin-audit';
import { clearEntitlementsCache, toPlanSummary } from '../../../lib/entitlements';
import { badRequest, notFound } from '../../../lib/errors';
import { success } from '../../../lib/http';
import { prismaAdmin as prisma } from '../../../lib/prisma';
import type { AppInstance } from '../../../types';

const planInclude = {
  features: {
    include: { feature: true },
  },
} as const;

export async function adminPlanRoutes(app: AppInstance): Promise<void> {
  app.get(
    '/admin/plans',
    {
      preHandler: [app.requireAdminRole()],
      schema: {
        tags: ['Admin'],
        summary: 'Daftar paket dan fitur',
        security: [{ bearerAuth: [] }],
      },
    },
    async () => {
      const plans = await prisma.plan.findMany({
        include: planInclude,
        orderBy: [{ sortOrder: 'asc' }, { price: 'asc' }],
      });

      return success(plans.map(toPlanSummary));
    },
  );

  app.patch(
    '/admin/plans/:id',
    {
      preHandler: [app.requireAdminRole(['ADMIN'])],
      schema: {
        tags: ['Admin'],
        summary: 'Ubah paket',
        security: [{ bearerAuth: [] }],
        params: planIdParamSchema,
        body: updatePlanSchema,
      },
    },
    async (request) => {
      const before = await prisma.plan.findUnique({
        where: { id: request.params.id },
        include: planInclude,
      });

      if (!before) {
        throw notFound('Paket tidak ditemukan.');
      }

      const plan = await prisma.plan.update({
        where: { id: before.id },
        data: request.body,
        include: planInclude,
      });

      await writeAdminAudit({
        actor: request.admin,
        action: `Mengubah paket ${plan.name}`,
        entityType: 'plan',
        entityId: plan.id,
        before: {
          name: before.name,
          price: Number(before.price),
          maxOutlets: before.maxOutlets,
          maxStaff: before.maxStaff,
          maxProducts: before.maxProducts,
          isActive: before.isActive,
        },
        after: {
          name: plan.name,
          price: Number(plan.price),
          maxOutlets: plan.maxOutlets,
          maxStaff: plan.maxStaff,
          maxProducts: plan.maxProducts,
          isActive: plan.isActive,
        },
      });

      clearEntitlementsCache();
      return success(toPlanSummary(plan));
    },
  );

  app.put(
    '/admin/plans/:id/features',
    {
      preHandler: [app.requireAdminRole(['ADMIN'])],
      schema: {
        tags: ['Admin'],
        summary: 'Ubah fitur yang aktif pada paket',
        security: [{ bearerAuth: [] }],
        params: planIdParamSchema,
        body: updatePlanFeaturesSchema,
      },
    },
    async (request) => {
      const before = await prisma.plan.findUnique({
        where: { id: request.params.id },
        include: planInclude,
      });

      if (!before) {
        throw notFound('Paket tidak ditemukan.');
      }

      const featureCodes = request.body.features;
      const features = await prisma.feature.findMany({
        where: { code: { in: featureCodes } },
      });

      if (features.length !== featureCodes.length) {
        throw badRequest('Sebagian fitur tidak ditemukan.');
      }

      const plan = await prisma.$transaction(async (tx) => {
        await tx.planFeature.deleteMany({ where: { planId: before.id } });
        if (features.length > 0) {
          await tx.planFeature.createMany({
            data: features.map((feature) => ({
              planId: before.id,
              featureId: feature.id,
              enabled: true,
            })),
          });
        }

        return tx.plan.findUniqueOrThrow({
          where: { id: before.id },
          include: planInclude,
        });
      });

      await writeAdminAudit({
        actor: request.admin,
        action: `Mengubah fitur paket ${plan.name}`,
        entityType: 'plan_features',
        entityId: plan.id,
        before: {
          features: before.features.filter((item) => item.enabled).map((item) => item.feature.code),
        },
        after: {
          features: featureCodes,
        },
      });

      clearEntitlementsCache();
      return success(toPlanSummary(plan));
    },
  );
}
