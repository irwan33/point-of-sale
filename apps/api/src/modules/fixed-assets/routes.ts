import {
  FIXED_ASSET_FUNDING_SOURCE_LABELS,
  FIXED_ASSET_STATUS_LABELS,
  TIMEZONE_IANA,
  createFixedAssetSchema,
  fixedAssetIdParamSchema,
  fixedAssetListQuerySchema,
  voidFixedAssetSchema,
} from '@pos/shared';

import type { Prisma } from '@pos/db';

import { actorFromUser } from '../../lib/actor';
import { writeAudit } from '../../lib/audit';
import {
  accumulatedDepreciation,
  monthlyDepreciation,
} from '../../lib/depreciation';
import { badRequest, notFound } from '../../lib/errors';
import { paginationMeta, success } from '../../lib/http';
import { prisma } from '../../lib/prisma';
import { numberValue } from '../../lib/serialization';
import { getStoreContext, getStoreTimezone } from '../../lib/store';
import type { AppInstance } from '../../types';

function dateOnly(value: string): Date {
  return new Date(`${value}T00:00:00.000Z`);
}

function dateKey(date: Date): string {
  return date.toISOString().slice(0, 10);
}

function todayInTimezone(timezone: ReturnType<typeof getStoreTimezone>): string {
  return new Intl.DateTimeFormat('en-CA', {
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    timeZone: TIMEZONE_IANA[timezone],
  }).format(new Date());
}

const assetInclude = {
  loan: { select: { id: true, lender: true } },
  createdBy: { select: { name: true } },
  voidedBy: { select: { name: true } },
  equityEntry: { select: { id: true, type: true, amount: true, voidedAt: true } },
} as const;

type AssetWithRelations = Prisma.FixedAssetGetPayload<{ include: typeof assetInclude }>;

function serializeAsset(asset: AssetWithRelations, asOf: Date) {
  const cost = numberValue(asset.cost);
  const salvage = numberValue(asset.salvageValue);
  const accumulated = accumulatedDepreciation(
    {
      acquisitionDate: asset.acquisitionDate,
      cost,
      salvageValue: salvage,
      usefulLifeMonths: asset.usefulLifeMonths,
      voidedAt: asset.voidedAt,
    },
    asOf,
  );

  return {
    id: asset.id,
    name: asset.name,
    acquisitionDate: dateKey(asset.acquisitionDate),
    cost,
    usefulLifeMonths: asset.usefulLifeMonths,
    salvageValue: salvage,
    method: asset.method,
    fundingSource: asset.fundingSource,
    fundingSourceLabel: FIXED_ASSET_FUNDING_SOURCE_LABELS[asset.fundingSource],
    status: asset.status,
    statusLabel: FIXED_ASSET_STATUS_LABELS[asset.status],
    loan: asset.loan,
    equityEntry: asset.equityEntry
      ? {
          id: asset.equityEntry.id,
          type: asset.equityEntry.type,
          amount: numberValue(asset.equityEntry.amount),
          voidedAt: asset.equityEntry.voidedAt?.toISOString() ?? null,
        }
      : null,
    monthlyDepreciation: monthlyDepreciation({
      acquisitionDate: asset.acquisitionDate,
      cost,
      salvageValue: salvage,
      usefulLifeMonths: asset.usefulLifeMonths,
      voidedAt: asset.voidedAt,
    }),
    accumulatedDepreciation: accumulated,
    netBookValue: cost - accumulated,
    createdById: asset.createdById,
    createdByName: asset.createdBy?.name ?? null,
    createdAt: asset.createdAt.toISOString(),
    voidedAt: asset.voidedAt?.toISOString() ?? null,
    voidedById: asset.voidedById,
    voidedByName: asset.voidedBy?.name ?? null,
    voidReason: asset.voidReason,
  };
}

export async function fixedAssetRoutes(app: AppInstance): Promise<void> {
  app.get(
    '/fixed-assets',
    {
      preHandler: [app.requirePermission('view_reports')],
      schema: {
        tags: ['Fixed Assets'],
        summary: 'Daftar aset tetap',
        security: [{ bearerAuth: [] }],
        querystring: fixedAssetListQuerySchema,
      },
    },
    async (request) => {
      const { page, limit, status } = request.query;
      const where = status ? { status } : {};
      const [total, assets] = await Promise.all([
        prisma.fixedAsset.count({ where }),
        prisma.fixedAsset.findMany({
          where,
          include: assetInclude,
          orderBy: [{ acquisitionDate: 'desc' }, { createdAt: 'desc' }],
          skip: (page - 1) * limit,
          take: limit,
        }),
      ]);
      const asOf = new Date();

      return success(
        assets.map((asset) => serializeAsset(asset, asOf)),
        paginationMeta(total, page, limit),
      );
    },
  );

  app.post(
    '/fixed-assets',
    {
      preHandler: [app.requirePermission('manage_fixed_assets')],
      schema: {
        tags: ['Fixed Assets'],
        summary: 'Tambah aset tetap',
        security: [{ bearerAuth: [] }],
        body: createFixedAssetSchema,
      },
    },
    async (request) => {
      const store = await getStoreContext();
      const timezone = getStoreTimezone(store);
      const today = todayInTimezone(timezone);

      if (request.body.acquisitionDate > today) {
        throw badRequest('Tanggal perolehan tidak boleh di masa depan.');
      }

      if (request.body.salvageValue > request.body.cost) {
        throw badRequest('Nilai residu tidak boleh melebihi harga perolehan.');
      }

      if (request.body.fundingSource === 'UTANG' && !request.body.loanId) {
        throw badRequest('Aset dengan sumber utang wajib memilih pinjaman.');
      }

      if (request.body.fundingSource !== 'UTANG' && request.body.loanId) {
        throw badRequest('Pinjaman hanya boleh dipilih untuk sumber dana utang.');
      }

      const loan =
        request.body.fundingSource === 'UTANG' && request.body.loanId
          ? await prisma.loan.findUnique({ where: { id: request.body.loanId } })
          : null;

      if (request.body.fundingSource === 'UTANG' && (!loan || loan.status !== 'ACTIVE')) {
        throw badRequest('Pinjaman tidak ditemukan atau tidak aktif.');
      }

      const actor = actorFromUser(request.user);
      const asset = await prisma.$transaction(async (tx) => {
        const created = await tx.fixedAsset.create({
          data: {
            tenantId: request.user.tenantId,
            name: request.body.name,
            acquisitionDate: dateOnly(request.body.acquisitionDate),
            cost: request.body.cost,
            usefulLifeMonths: request.body.usefulLifeMonths,
            salvageValue: request.body.salvageValue,
            method: 'GARIS_LURUS',
            fundingSource: request.body.fundingSource,
            loanId: request.body.loanId ?? null,
            createdById: request.user.sub,
          },
        });

        if (request.body.fundingSource === 'SETORAN_PEMILIK') {
          await tx.ownerEquityEntry.create({
            data: {
              tenantId: request.user.tenantId,
              date: dateOnly(request.body.acquisitionDate),
              type: 'SETORAN_ASET',
              amount: request.body.cost,
              paymentMethod: 'LAINNYA',
              description: `Setoran aset: ${request.body.name}`,
              createdById: request.user.sub,
              fixedAssetId: created.id,
            },
          });
        }

        return tx.fixedAsset.findUniqueOrThrow({
          where: { id: created.id },
          include: assetInclude,
        });
      });

      await writeAudit(
        actor,
        `Menambah aset tetap ${asset.name}`,
        'fixed_asset',
        asset.id,
        { cost: request.body.cost, fundingSource: request.body.fundingSource },
      );

      return success(serializeAsset(asset, new Date()));
    },
  );

  app.post(
    '/fixed-assets/:id/void',
    {
      preHandler: [app.requirePermission('manage_fixed_assets')],
      schema: {
        tags: ['Fixed Assets'],
        summary: 'Void aset tetap',
        security: [{ bearerAuth: [] }],
        params: fixedAssetIdParamSchema,
        body: voidFixedAssetSchema,
      },
    },
    async (request) => {
      const before = await prisma.fixedAsset.findUnique({
        where: { id: request.params.id },
        include: assetInclude,
      });
      if (!before) {
        throw notFound('Aset tetap tidak ditemukan.');
      }
      if (before.status === 'VOID' || before.voidedAt) {
        throw badRequest('Aset tetap sudah di-void.');
      }

      const actor = actorFromUser(request.user);
      const asset = await prisma.$transaction(async (tx) => {
        const voidedAt = new Date();
        if (before.equityEntry && !before.equityEntry.voidedAt) {
          await tx.ownerEquityEntry.update({
            where: { id: before.equityEntry.id },
            data: {
              voidedAt,
              voidedById: request.user.sub,
              voidReason: `Void aset: ${request.body.reason}`,
            },
          });
        }

        return tx.fixedAsset.update({
          where: { id: before.id },
          data: {
            status: 'VOID',
            voidedAt,
            voidedById: request.user.sub,
            voidReason: request.body.reason,
          },
          include: assetInclude,
        });
      });

      await writeAudit(
        actor,
        `Void aset tetap ${before.name}`,
        'fixed_asset',
        before.id,
        { reason: request.body.reason },
      );

      return success(serializeAsset(asset, new Date()));
    },
  );
}
