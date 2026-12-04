import { planDisplayName } from '@pos/shared';

import { success } from '../../../lib/http';
import { prismaAdmin as prisma } from '../../../lib/prisma';
import type { AppInstance } from '../../../types';

function startOfMonth(date: Date): Date {
  return new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), 1));
}

export async function adminDashboardRoutes(app: AppInstance): Promise<void> {
  app.get(
    '/admin/dashboard',
    {
      preHandler: [app.requireAdminRole()],
      schema: {
        tags: ['Admin'],
        summary: 'Ringkasan dashboard admin',
        security: [{ bearerAuth: [] }],
      },
    },
    async () => {
      const now = new Date();
      const attentionLimit = new Date(now.getTime() + 10 * 86_400_000);
      const [tenants, recentAudit] = await Promise.all([
        prisma.tenant.findMany({
          include: {
            subscription: {
              include: { plan: true },
            },
          },
        }),
        prisma.adminAuditLog.findMany({
          orderBy: { createdAt: 'desc' },
          take: 8,
        }),
      ]);

      const byStatus: Record<string, number> = {
        TRIAL: 0,
        ACTIVE: 0,
        OVERDUE: 0,
        SUSPENDED: 0,
        TERMINATED: 0,
      };

      let mrr = 0;
      const planDistribution: Record<string, number> = {};

      for (const tenant of tenants) {
        byStatus[tenant.status] = (byStatus[tenant.status] ?? 0) + 1;
        if (tenant.subscription && ['ACTIVE', 'OVERDUE'].includes(tenant.status)) {
          mrr += Number(tenant.subscription.plan.price);
          const planName = planDisplayName(tenant.subscription.plan.code, tenant.subscription.plan.name);
          planDistribution[planName] = (planDistribution[planName] ?? 0) + 1;
        }
      }

      const attention = tenants
        .filter((tenant) => {
          if (tenant.status === 'OVERDUE') {
            return true;
          }

          return (
            tenant.status === 'TRIAL' &&
            tenant.trialEndsAt !== null &&
            tenant.trialEndsAt <= attentionLimit
          );
        })
        .sort((a, b) => a.name.localeCompare(b.name))
        .map((tenant) => ({
          id: tenant.id,
          name: tenant.name,
          status: tenant.status,
          plan: tenant.subscription ? planDisplayName(tenant.subscription.plan.code, tenant.subscription.plan.name) : null,
          endsAt:
            tenant.status === 'TRIAL'
              ? (tenant.trialEndsAt?.toISOString() ?? null)
              : (tenant.subscription?.currentPeriodEnd.toISOString() ?? null),
        }));

      const churnThisMonth = tenants.filter(
        (tenant) => tenant.terminatedAt !== null && tenant.terminatedAt >= startOfMonth(now),
      ).length;

      return success({
        generatedAt: now.toISOString(),
        totalTenants: tenants.length,
        mrr,
        byStatus,
        churnThisMonth,
        planDistribution: Object.entries(planDistribution).map(([name, count]) => ({
          name,
          count,
        })),
        attention,
        recentAudit: recentAudit.map((log) => ({
          id: log.id,
          actorName: log.actorName,
          action: log.action,
          createdAt: log.createdAt.toISOString(),
        })),
      });
    },
  );
}
