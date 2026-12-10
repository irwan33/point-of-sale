import { createHash, randomBytes } from 'node:crypto';

import type { Prisma } from '@pos/db';
import {
  DEFAULT_RECEIPT_SETTINGS,
  DEFAULT_STORE_HOURS,
  DEFAULT_STORE_PROFILE,
  DEFAULT_STORE_SETTINGS,
  RESERVED_TENANT_SLUGS,
  TRIAL_DAYS,
  createRandomToken,
  planDisplayName,
} from '@pos/shared';

import { hashPin } from './password';

const SETUP_TOKEN_DAYS = 7;
// Pendaftar memilih paket BASIC atau USAHA (Expert) di Langkah 3 (keputusan 2026-12-04); trial TRIAL_DAYS hari.
export { TRIAL_DAYS };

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

/**
 * Slug otomatis dari nama toko bila pendaftar tidak mengisinya: nama -> slug, cadangan/terlalu pendek
 * diberi awalan "toko-", bentrok diberi angka (-2, -3, ...). Keunikan akhir tetap dijaga UNIQUE di DB.
 */
export async function suggestTenantSlug(
  name: string,
  isTaken: (slug: string) => Promise<boolean>,
): Promise<string> {
  let base = normalizeTenantSlug(name).slice(0, 26).replace(/-+$/g, '');
  const valid = (slug: string) => {
    try {
      assertTenantSlug(slug);
      return true;
    } catch {
      return false;
    }
  };
  if (!valid(base)) base = normalizeTenantSlug(`toko-${base}`).slice(0, 26).replace(/-+$/g, '');
  if (!valid(base)) base = 'toko';
  for (let index = 1; index <= 50; index += 1) {
    const candidate = index === 1 ? base : `${base}-${index}`;
    if (valid(candidate) && !(await isTaken(candidate))) return candidate;
  }
  return `${base}-${randomBytes(3).toString('hex')}`;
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

export async function createOwnerWithSetupToken(
  tx: Prisma.TransactionClient,
  input: { tenantId: string; storeId: string; ownerName: string },
): Promise<{ ownerId: string; setupToken: string; setupExpiresAt: Date }> {
  const setupToken = createRandomToken(24);
  const setupExpiresAt = new Date(Date.now() + SETUP_TOKEN_DAYS * 86_400_000);
  const owner = await tx.staff.create({
    data: {
      tenantId: input.tenantId,
      storeId: input.storeId,
      name: input.ownerName || 'Pemilik',
      role: 'OWNER',
      pinHash: await hashPin(createRandomToken(24)),
      isActive: true,
      mustChangePin: true,
      setupTokenHash: hashSetupToken(setupToken),
      setupTokenExpiresAt: setupExpiresAt,
    },
  });
  return { ownerId: owner.id, setupToken, setupExpiresAt };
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

  const owner = await createOwnerWithSetupToken(tx, {
    tenantId: input.tenantId,
    storeId: store.id,
    ownerName: input.ownerName,
  });

  return { storeId: store.id, ...owner };
}

export interface CreateTenantInput {
  name: string;
  slug: string;
  ownerName: string;
  planId: string;
  /** Paket yang batasnya berlaku selama status TRIAL; kosong = batas `planId`. */
  trialPlanId?: string;
  trialDays?: number;
  notes?: string;
  now?: Date;
  /** Nama pelaku di audit log (bawaan: nama pemilik). */
  actorName?: string;
}

/** Satu-satunya jalur pembuatan tenant (admin dan pendaftaran mandiri): tenant, subscription, toko, pengaturan, OWNER. */
export async function createTenant(tx: Prisma.TransactionClient, input: CreateTenantInput) {
  const now = input.now ?? new Date();
  const trialEndsAt = new Date(now.getTime() + (input.trialDays ?? TRIAL_DAYS) * 86_400_000);
  const tenant = await tx.tenant.create({
    data: {
      name: input.name,
      slug: input.slug,
      ownerName: input.ownerName,
      status: 'TRIAL',
      trialEndsAt,
      notes: input.notes,
    },
  });
  await tx.subscription.create({
    data: {
      tenantId: tenant.id,
      planId: input.planId,
      trialPlanId: input.trialPlanId,
      currentPeriodStart: now,
      currentPeriodEnd: trialEndsAt,
    },
  });
  const provisioning = await provisionTenant(tx, {
    tenantId: tenant.id,
    tenantName: tenant.name,
    slug: tenant.slug,
    ownerName: input.ownerName,
  });
  const plan = await tx.plan.findUniqueOrThrow({ where: { id: input.planId }, select: { code: true, name: true } });
  await tx.auditLog.create({
    data: {
      tenantId: tenant.id,
      storeId: provisioning.storeId,
      actorName: (input.actorName ?? input.ownerName).slice(0, 80),
      action: `Usaha dibuat dengan paket ${planDisplayName(plan.code, plan.name)} (trial ${input.trialDays ?? TRIAL_DAYS} hari)`,
      entityType: 'subscription',
      entityId: tenant.id,
      metadata: { planCode: plan.code, trialEndsAt: trialEndsAt.toISOString() },
    },
  });
  return { tenant, trialEndsAt, ...provisioning };
}
