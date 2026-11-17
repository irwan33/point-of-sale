import { createHash } from 'node:crypto';

import type { Prisma } from '@pos/db';
import {
  DEFAULT_RECEIPT_SETTINGS,
  DEFAULT_STORE_HOURS,
  DEFAULT_STORE_PROFILE,
  DEFAULT_STORE_SETTINGS,
  RESERVED_TENANT_SLUGS,
  createRandomToken,
} from '@pos/shared';

import { hashPin } from './password';

const SETUP_TOKEN_DAYS = 7;

export function normalizeTenantSlug(input: string): string {
  return input
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .replace(/-+/g, '-')
    .slice(0, 30)
    .replace(/^-+|-+$/g, '');
}

export function assertTenantSlug(slug: string): void {
  if (!/^[a-z0-9](?:[a-z0-9-]{1,28})[a-z0-9]$/.test(slug)) {
    throw new Error('Slug tenant tidak valid.');
  }
  if ((RESERVED_TENANT_SLUGS as readonly string[]).includes(slug)) {
    throw new Error('Slug tenant tidak diizinkan.');
  }
}

function hashSetupToken(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}

export interface ProvisionTenantInput {
  tenantId: string;
  tenantName: string;
  slug: string;
  ownerName: string;
}

export interface ProvisionTenantResult {
  storeId: string;
  ownerId: string;
  setupToken: string;
  setupExpiresAt: Date;
}

export async function provisionTenant(
  tx: Prisma.TransactionClient,
  input: ProvisionTenantInput,
): Promise<ProvisionTenantResult> {
  const store = await tx.store.create({
    data: {
      tenantId: input.tenantId,
      name: input.tenantName,
      slug: input.slug,
      tagline: DEFAULT_STORE_PROFILE.tagline,
      address: DEFAULT_STORE_PROFILE.address,
      city: DEFAULT_STORE_PROFILE.city,
      phone: DEFAULT_STORE_PROFILE.phone,
      email: DEFAULT_STORE_PROFILE.email,
      timezone: DEFAULT_STORE_PROFILE.timezone,
      logoUrl: DEFAULT_STORE_PROFILE.logoUrl,
      isActive: true,
    },
  });

  await tx.storeSetting.create({
    data: { tenantId: input.tenantId, storeId: store.id, ...DEFAULT_STORE_SETTINGS },
  });
  await tx.receiptSetting.create({
    data: { tenantId: input.tenantId, storeId: store.id, ...DEFAULT_RECEIPT_SETTINGS },
  });
  await tx.storeHour.createMany({
    data: DEFAULT_STORE_HOURS.map((hour) => ({
      tenantId: input.tenantId,
      storeId: store.id,
      dayOfWeek: hour.dayOfWeek,
      isOpen: hour.isOpen,
      openTime: hour.openTime,
      closeTime: hour.closeTime,
    })),
  });
  for (const channel of ['POS', 'QR', 'WEB'] as const) {
    await tx.channelSync.create({
      data: { tenantId: input.tenantId, storeId: store.id, channel, status: 'OK' },
    });
  }
  for (const channel of ['POS', 'TABLE_QR', 'WEBSITE'] as const) {
    await tx.orderSequence.create({
      data: { tenantId: input.tenantId, storeId: store.id, channel, lastNumber: 0 },
    });
  }

  const setupToken = createRandomToken(24);
  const setupExpiresAt = new Date(Date.now() + SETUP_TOKEN_DAYS * 86_400_000);
  const ownerPinHash = await hashPin(createRandomToken(24));
  const owner = await tx.staff.create({
    data: {
      tenantId: input.tenantId,
      storeId: store.id,
      name: input.ownerName || 'Pemilik',
      role: 'OWNER',
      pinHash: ownerPinHash,
      isActive: true,
      mustChangePin: true,
      setupTokenHash: hashSetupToken(setupToken),
      setupTokenExpiresAt: setupExpiresAt,
    },
  });

  return { storeId: store.id, ownerId: owner.id, setupToken, setupExpiresAt };
}
