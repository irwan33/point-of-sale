import { success } from '../../lib/http';
import { getEntitlements } from '../../lib/entitlements';
import type { AppInstance } from '../../types';

export async function entitlementRoutes(app: AppInstance): Promise<void> {
  app.get(
    '/entitlements',
    {
      preHandler: [app.authenticate],
      schema: {
        tags: ['Tenant'],
        summary: 'Paket, fitur, batas, dan pemakaian tenant',
        security: [{ bearerAuth: [] }],
      },
    },
    async (request) => success(await getEntitlements(request.user.tenantId)),
  );
}
