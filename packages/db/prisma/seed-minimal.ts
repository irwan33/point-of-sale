import { PrismaClient } from '@prisma/client';
import bcrypt from 'bcryptjs';
import { config } from 'dotenv';
import { fileURLToPath } from 'node:url';

import {
  DEFAULT_RECEIPT_SETTINGS,
  DEFAULT_STORE_HOURS,
  DEFAULT_STORE_PROFILE,
  DEFAULT_STORE_SETTINGS,
  FEATURE_CATALOG,
  PLAN_CATALOG,
} from '@pos/shared';

config({ path: fileURLToPath(new URL('../../../.env', import.meta.url)) });
config({ path: fileURLToPath(new URL('../.env', import.meta.url)) });

const prisma = new PrismaClient();
const DAY_MS = 86_400_000;

const FEATURES = FEATURE_CATALOG;
// Sumber tunggal paket: packages/shared/src/constants/plans.ts.
const PLANS = PLAN_CATALOG;

function addDays(date: Date, days: number): Date {
  return new Date(date.getTime() + days * DAY_MS);
}

async function main(): Promise<void> {
  const seedPin = process.env.SEED_OWNER_PIN;
  if (!seedPin || !/^\d{4}$/.test(seedPin)) {
    throw new Error('SEED_OWNER_PIN wajib diisi dengan PIN 4 digit unik saat setup pertama.');
  }
  if (
    process.env.NODE_ENV === 'production' &&
    ['0000', '1111', '1234', '2468', '9999'].includes(seedPin)
  ) {
    throw new Error('PIN default/lemah ditolak di produksi. Set SEED_OWNER_PIN unik saat setup.');
  }

  const adminEmail = process.env.ADMIN_BOOTSTRAP_EMAIL?.trim().toLowerCase();
  const adminPassword = process.env.ADMIN_BOOTSTRAP_PASSWORD;
  const adminName = process.env.ADMIN_BOOTSTRAP_NAME?.trim() || 'Admin';
  const now = new Date();

  await prisma.$transaction(async (tx) => {
    const featureIds = new Map<string, string>();
    for (const feature of FEATURES) {
      const row = await tx.feature.upsert({
        where: { code: feature.code },
        update: { name: feature.name, description: feature.description },
        create: feature,
      });
      featureIds.set(feature.code, row.id);
    }

    const planIds = new Map<string, string>();
    for (const plan of PLANS) {
      const row = await tx.plan.upsert({
        where: { code: plan.code },
        update: {
          name: plan.name,
          price: plan.price,
          maxOutlets: plan.maxOutlets,
          maxStaff: plan.maxStaff,
          maxProducts: plan.maxProducts,
          isActive: true,
        },
        create: {
          code: plan.code,
          name: plan.name,
          price: plan.price,
          maxOutlets: plan.maxOutlets,
          maxStaff: plan.maxStaff,
          maxProducts: plan.maxProducts,
          isActive: true,
        },
      });
      planIds.set(plan.code, row.id);
      await tx.planFeature.deleteMany({ where: { planId: row.id } });
      if (plan.features.length > 0) {
        await tx.planFeature.createMany({
          data: plan.features.map((code) => ({
            planId: row.id,
            featureId: featureIds.get(code)!,
            enabled: true,
          })),
        });
      }
    }

    const tenant = await tx.tenant.upsert({
      where: { slug: DEFAULT_STORE_PROFILE.slug },
      update: {
        name: DEFAULT_STORE_PROFILE.name,
        ownerName: 'Pemilik',
        status: 'ACTIVE',
        trialEndsAt: null,
        subscriptionEndsAt: addDays(now, 30),
        suspendedAt: null,
        terminatedAt: null,
        deleteAfter: null,
      },
      create: {
        name: DEFAULT_STORE_PROFILE.name,
        slug: DEFAULT_STORE_PROFILE.slug,
        ownerName: 'Pemilik',
        status: 'ACTIVE',
        subscriptionEndsAt: addDays(now, 30),
      },
    });

    await tx.subscription.upsert({
      where: { tenantId: tenant.id },
      update: {
        planId: planIds.get('USAHA')!,
        currentPeriodStart: now,
        currentPeriodEnd: addDays(now, 30),
        cancelAtPeriodEnd: false,
      },
      create: {
        tenantId: tenant.id,
        planId: planIds.get('USAHA')!,
        currentPeriodStart: now,
        currentPeriodEnd: addDays(now, 30),
      },
    });

    const store = await tx.store.upsert({
      where: { slug: DEFAULT_STORE_PROFILE.slug },
      update: {
        tenantId: tenant.id,
        name: DEFAULT_STORE_PROFILE.name,
        tagline: DEFAULT_STORE_PROFILE.tagline,
        address: DEFAULT_STORE_PROFILE.address,
        city: DEFAULT_STORE_PROFILE.city,
        phone: DEFAULT_STORE_PROFILE.phone,
        email: DEFAULT_STORE_PROFILE.email,
        timezone: DEFAULT_STORE_PROFILE.timezone,
        logoUrl: DEFAULT_STORE_PROFILE.logoUrl,
        isActive: true,
      },
      create: {
        tenantId: tenant.id,
        name: DEFAULT_STORE_PROFILE.name,
        slug: DEFAULT_STORE_PROFILE.slug,
        tagline: DEFAULT_STORE_PROFILE.tagline,
        address: DEFAULT_STORE_PROFILE.address,
        city: DEFAULT_STORE_PROFILE.city,
        phone: DEFAULT_STORE_PROFILE.phone,
        email: DEFAULT_STORE_PROFILE.email,
        timezone: DEFAULT_STORE_PROFILE.timezone,
        logoUrl: DEFAULT_STORE_PROFILE.logoUrl,
      },
    });

    await tx.storeSetting.upsert({
      where: { storeId: store.id },
      update: { tenantId: tenant.id, ...DEFAULT_STORE_SETTINGS },
      create: { tenantId: tenant.id, storeId: store.id, ...DEFAULT_STORE_SETTINGS },
    });
    await tx.receiptSetting.upsert({
      where: { storeId: store.id },
      update: { tenantId: tenant.id, ...DEFAULT_RECEIPT_SETTINGS },
      create: { tenantId: tenant.id, storeId: store.id, ...DEFAULT_RECEIPT_SETTINGS },
    });
    for (const hour of DEFAULT_STORE_HOURS) {
      await tx.storeHour.upsert({
        where: { storeId_dayOfWeek: { storeId: store.id, dayOfWeek: hour.dayOfWeek } },
        update: {
          tenantId: tenant.id,
          isOpen: hour.isOpen,
          openTime: hour.openTime,
          closeTime: hour.closeTime,
        },
        create: {
          tenantId: tenant.id,
          storeId: store.id,
          dayOfWeek: hour.dayOfWeek,
          isOpen: hour.isOpen,
          openTime: hour.openTime,
          closeTime: hour.closeTime,
        },
      });
    }

    const pinHash = await bcrypt.hash(seedPin, 10);
    await tx.staff.upsert({
      where: { storeId_name: { storeId: store.id, name: 'Pemilik' } },
      update: {
        tenantId: tenant.id,
        role: 'OWNER',
        isActive: true,
        pinHash,
        pinUpdatedAt: now,
        mustChangePin: false,
      },
      create: {
        tenantId: tenant.id,
        storeId: store.id,
        name: 'Pemilik',
        role: 'OWNER',
        pinHash,
        isActive: true,
        mustChangePin: false,
        pinUpdatedAt: now,
      },
    });

    for (const channel of ['POS', 'QR', 'WEB'] as const) {
      await tx.channelSync.upsert({
        where: { storeId_channel: { storeId: store.id, channel } },
        update: { tenantId: tenant.id, status: 'OK', lastSyncedAt: now },
        create: { tenantId: tenant.id, storeId: store.id, channel, status: 'OK', lastSyncedAt: now },
      });
    }
    for (const channel of ['POS', 'TABLE_QR', 'WEBSITE'] as const) {
      await tx.orderSequence.upsert({
        where: { storeId_channel: { storeId: store.id, channel } },
        update: { tenantId: tenant.id },
        create: { tenantId: tenant.id, storeId: store.id, channel, lastNumber: 0 },
      });
    }

    if (adminEmail && adminPassword) {
      const passwordHash = await bcrypt.hash(adminPassword, 12);
      await tx.adminUser.upsert({
        where: { email: adminEmail },
        update: { name: adminName, role: 'ADMIN', isActive: true },
        create: {
          email: adminEmail,
          name: adminName,
          passwordHash,
          role: 'ADMIN',
          isActive: true,
        },
      });
    }
  });

  process.stdout.write('Seed minimal selesai: satu tenant kosong.\n');
}

main()
  .then(async () => prisma.$disconnect())
  .catch(async (error: unknown) => {
    console.error(error);
    await prisma.$disconnect();
    process.exit(1);
  });
