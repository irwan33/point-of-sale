import { getEnv } from './env';
import { AppError } from './lib/errors';
import { getTenantContext } from './lib/tenant-context';
import { getStoreContext, getStoreTimezone } from './lib/store';
import { localDateString } from './lib/time';
import { prismaAdmin } from './lib/prisma';
import { auditRoutes } from './modules/audit/routes';
import { adminAuthRoutes } from './modules/admin/auth/routes';
import { adminBankAccountRoutes } from './modules/admin/bank-accounts/routes';
import { adminDashboardRoutes } from './modules/admin/dashboard/routes';
import { adminInvoiceRoutes } from './modules/admin/invoices/routes';
import { adminPlanRoutes } from './modules/admin/plans/routes';
import { adminTenantRoutes } from './modules/admin/tenants/routes';
import { entitlementRoutes } from './modules/entitlements/routes';
import { assertFeature, getEntitlements } from './lib/entitlements';
import { featureForRoute } from './lib/feature-routes';
import { accountRoutes } from './modules/auth/account';
import { codeRoutes } from './modules/auth/codes';
import { authRoutes } from './modules/auth/routes';
import { handoffRoutes } from './modules/auth/handoff';
import { signupRoutes } from './modules/auth/register';
import { tenantPickerRoutes } from './modules/auth/tenant-picker';
import { passwordAuthRoutes } from './modules/auth/password';
import { billingRoutes } from './modules/billing/routes';
import { categoryRoutes } from './modules/categories/routes';
import { channelRoutes } from './modules/channels/routes';
import { dashboardRoutes } from './modules/dashboard/routes';
import { devRoutes } from './modules/dev/routes';
import { cashCountRoutes } from './modules/cash-counts/routes';
import { equityRoutes } from './modules/equity/routes';
import { expenseRoutes } from './modules/expenses/routes';
import { ingredientRoutes } from './modules/ingredients/routes';
import { modifierGroupRoutes } from './modules/modifier-groups/routes';
import { modifierRoutes } from './modules/modifiers/routes';
import { orderRoutes } from './modules/orders/routes';
import { productRoutes } from './modules/products/routes';
import { periodCloseRoutes } from './modules/period-close/routes';
import { purchaseRoutes } from './modules/purchases/routes';
import { publicRoutes } from './modules/public/routes';
import { newsletterRoutes } from './modules/public/newsletter';
import { fixedAssetRoutes } from './modules/fixed-assets/routes';
import { loanRoutes } from './modules/loans/routes';
import { auditReportRoutes } from './modules/reports/audit';
import { financialReportRoutes } from './modules/reports/financial';
import { reportRoutes } from './modules/reports/routes';
import { serviceRequestRoutes } from './modules/service-requests/routes';
import { shippingRoutes } from './modules/shipping/routes';
import { staffRoutes } from './modules/staff/routes';
import { storeRoutes } from './modules/store/routes';
import { tableRoutes } from './modules/tables/routes';
import type { FastifyRequest } from 'fastify';

import type { AppInstance } from './types';

export const FINANCE_DATE_PATHS = [
  '/expenses',
  '/purchases',
  '/equity',
  '/fixed-assets',
  '/loans',
  '/cash-counts',
  '/shipping-handovers',
];

export const ORDER_MUTATION_PATHS = ['/orders', '/public/orders'];
export const STOCK_MUTATION_PATH = /\/ingredients\/[0-9a-f-]{36}\/(restock|adjustment|waste)/i;

async function recordDateForMutation(
  url: string,
  tenantId: string,
): Promise<string | null> {
  const match = /\/(expenses|purchases|equity|fixed-assets|loans|cash-counts|shipping-handovers)\/([0-9a-f-]{36})/i.exec(
    url,
  );
  if (!match) {
    return null;
  }

  const module = match[1];
  const id = match[2];
  if (!id) {
    return null;
  }

  if (module === 'expenses') {
    const row = await prismaAdmin.expense.findFirst({
      where: { id, tenantId },
      select: { date: true },
    });
    return row?.date.toISOString().slice(0, 10) ?? null;
  }
  if (module === 'purchases') {
    if (url.includes('/void')) {
      const row = await prismaAdmin.purchase.findFirst({
        where: { id, tenantId },
        select: { date: true },
      });
      return row?.date.toISOString().slice(0, 10) ?? null;
    }
    return null;
  }
  if (module === 'equity') {
    const row = await prismaAdmin.ownerEquityEntry.findFirst({
      where: { id, tenantId },
      select: { date: true },
    });
    return row?.date.toISOString().slice(0, 10) ?? null;
  }
  if (module === 'fixed-assets') {
    const row = await prismaAdmin.fixedAsset.findFirst({
      where: { id, tenantId },
      select: { acquisitionDate: true },
    });
    return row?.acquisitionDate.toISOString().slice(0, 10) ?? null;
  }
  if (module === 'loans') {
    if (url.includes('/void') || url.includes('/installments')) {
      const row = await prismaAdmin.loan.findFirst({
        where: { id, tenantId },
        select: { disbursementDate: true },
      });
      return row?.disbursementDate.toISOString().slice(0, 10) ?? null;
    }
    return null;
  }
  if (module === 'shipping-handovers') {
    const row = await prismaAdmin.shippingHandover.findFirst({
      where: { id, tenantId },
      select: { date: true },
    });
    return row?.date.toISOString().slice(0, 10) ?? null;
  }
  if (module === 'cash-counts') {
    const row = await prismaAdmin.cashCount.findFirst({
      where: { id, tenantId },
      select: { date: true },
    });
    return row?.date.toISOString().slice(0, 10) ?? null;
  }

  return null;
}

async function recordDateForOrder(
  url: string,
  tenantId: string,
  timezone: ReturnType<typeof getStoreTimezone>,
): Promise<string | null> {
  const match = /\/(?:public\/)?orders\/([^/?#]+)/.exec(url);
  const orderNo = match?.[1];
  if (!orderNo || orderNo === 'payments' || orderNo === 'refund') {
    return null;
  }

  const order = await prismaAdmin.order.findFirst({
    where: { orderNo, tenantId },
    select: { createdAt: true, confirmedAt: true },
  });
  const date = order?.confirmedAt ?? order?.createdAt;
  return date ? localDateString(date, timezone) : null;
}

export async function registerRoutes(app: AppInstance): Promise<void> {
  // Gerbang fitur paket dipasang setelah preHandler rute (autentikasi dulu, lalu 402 bila fitur tidak ada).
  app.addHook('onRoute', (route) => {
    const feature = featureForRoute(route.url);
    if (!feature) return;
    const gate = async (request: FastifyRequest) => {
      assertFeature(await getEntitlements(request.user.tenantId), feature);
    };
    const existing = route.preHandler ? (Array.isArray(route.preHandler) ? route.preHandler : [route.preHandler]) : [];
    route.preHandler = [...existing, gate];
  });

  app.addHook('preHandler', async (request) => {
    if (request.method === 'GET' || request.method === 'DELETE') {
      return;
    }

    const isFinancePath = FINANCE_DATE_PATHS.some((path) => request.url.includes(path));
    const isOrderPath = ORDER_MUTATION_PATHS.some((path) => request.url.includes(path));
    const isStockMutation = STOCK_MUTATION_PATH.test(request.url);
    if (!isFinancePath && !isOrderPath && !isStockMutation) {
      return;
    }

    const tenantId = getTenantContext()?.tenantId;
    if (!tenantId) {
      return;
    }

    const body = request.body as Record<string, unknown> | undefined;
    const bodyDates = [
      typeof body?.date === 'string' ? body.date : null,
      typeof body?.acquisitionDate === 'string' ? body.acquisitionDate : null,
      typeof body?.disbursementDate === 'string' ? body.disbursementDate : null,
    ].filter((value): value is string => Boolean(value));

    let timezone: ReturnType<typeof getStoreTimezone> | null = null;
    if (isOrderPath || isStockMutation) {
      timezone = getStoreTimezone(await getStoreContext());
    }

    const actionDatedOrderMutation =
      isOrderPath && /\/(pay|payments|refund)(\/|$)/.test(request.url);
    const todayLocal = timezone ? localDateString(new Date(), timezone) : null;
    let recordDate =
      (await recordDateForMutation(request.url, tenantId)) ??
      (isOrderPath && timezone && !actionDatedOrderMutation
        ? await recordDateForOrder(request.url, tenantId, timezone)
        : null);

    if (!recordDate && (isOrderPath || isStockMutation)) {
      recordDate = todayLocal;
    }

    const dates = [...new Set([...bodyDates, ...(recordDate ? [recordDate] : [])])];

    for (const date of dates) {
      const yearMonth = date.slice(0, 7);
      const closed = await prismaAdmin.periodClose.findFirst({
        where: { tenantId, yearMonth, reopenedAt: null },
        select: { id: true, closedAt: true },
      });

      if (closed) {
        throw new AppError(
          'PERIOD_CLOSED',
          `Periode ${yearMonth} sudah ditutup. Buka kembali periode untuk mengubah transaksi.`,
          409,
          { yearMonth, closedAt: closed.closedAt.toISOString() },
        );
      }
    }
  });

  await authRoutes(app);
  await handoffRoutes(app);
  await signupRoutes(app);
  await tenantPickerRoutes(app);
  await passwordAuthRoutes(app);
  await accountRoutes(app);
  await codeRoutes(app);
  await entitlementRoutes(app);
  await billingRoutes(app);
  await adminAuthRoutes(app);
  await adminDashboardRoutes(app);
  await adminTenantRoutes(app);
  await adminPlanRoutes(app);
  await adminInvoiceRoutes(app);
  await adminBankAccountRoutes(app);
  await storeRoutes(app);
  await staffRoutes(app);
  await categoryRoutes(app);
  await ingredientRoutes(app);
  await productRoutes(app);
  await modifierRoutes(app);
  await modifierGroupRoutes(app);
  await app.register(async (scope) => {
    scope.addHook('preHandler', async (request, reply) => {
      await scope.authenticate(request, reply);
      const entitlements = await getEntitlements(request.user.tenantId);
      assertFeature(entitlements, 'qr');
    });
    await tableRoutes(scope);
  });
  await orderRoutes(app);
  await publicRoutes(app);
  await newsletterRoutes(app);
  await dashboardRoutes(app);
  await reportRoutes(app);
  await financialReportRoutes(app);
  await auditReportRoutes(app);
  await expenseRoutes(app);
  await purchaseRoutes(app);
  await equityRoutes(app);
  await fixedAssetRoutes(app);
  await loanRoutes(app);
  await cashCountRoutes(app);
  await shippingRoutes(app);
  await periodCloseRoutes(app);
  await channelRoutes(app);
  await auditRoutes(app);
  await serviceRequestRoutes(app);

  const env = getEnv();
  if (env.NODE_ENV !== 'production' && env.ENABLE_DEV_ROUTES) {
    await devRoutes(app);
  }
}
