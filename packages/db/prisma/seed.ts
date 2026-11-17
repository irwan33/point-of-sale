import { PrismaClient } from '@prisma/client';
import bcrypt from 'bcryptjs';
import { config } from 'dotenv';
import { fileURLToPath } from 'node:url';

import { createIngredientWithCost, writeIngredientCost } from '../src/ingredient-cost';
import {
  DEFAULT_RECEIPT_SETTINGS,
  DEFAULT_STORE_HOURS,
  DEFAULT_STORE_PROFILE,
  DEFAULT_STORE_SETTINGS,
  createRandomToken,
} from '@pos/shared';

config({ path: fileURLToPath(new URL('../../../.env', import.meta.url)) });
config({ path: fileURLToPath(new URL('../.env', import.meta.url)) });

const prisma = new PrismaClient();

type SeedProductChannel = 'POS' | 'QR' | 'WEB';
type SeedTableArea = 'INDOOR' | 'OUTDOOR';
type SeedStaffRole = 'OWNER' | 'MANAGER' | 'CASHIER' | 'KITCHEN';
type SeedOrderChannel = 'POS' | 'TABLE_QR' | 'WEBSITE';
type SeedModifierMode = 'ADD' | 'REPLACE';

interface SeedIngredient {
  name: string;
  baseUnit: string;
  stock: number;
  costPerBaseUnit: number;
  minStock: number;
  units: readonly {
    name: string;
    conversionFactor: number;
  }[];
}

interface SeedModifierEffect {
  mode: SeedModifierMode;
  ingredient: string;
  quantity: number;
  replaces?: string;
}

interface SeedModifier {
  name: string;
  price: number;
  effects: readonly SeedModifierEffect[];
}

interface SeedRecipeItem {
  ingredient: string;
  quantity: number;
}

interface SeedProduct {
  name: string;
  description: string;
  category: string;
  price: number;
  image: PhotoKey;
  recipe: readonly SeedRecipeItem[];
  modifiers: readonly string[];
  isTracked?: boolean;
  channels?: readonly SeedProductChannel[];
}

interface SeedTable {
  name: string;
  area: SeedTableArea;
  isActive: boolean;
}

interface SeedStaff {
  name: string;
  role: SeedStaffRole;
}

interface SeedSequence {
  channel: SeedOrderChannel;
  lastNumber: number;
}

const PHOTOS = {
  coffee: '1461023058943-07fcbe16d735',
  espresso: '1510707577719-ae7c14805e3a',
  matcha: '1515823064-d6e0c04616a7',
  chocolate: '1542990253-0b8be8e4e6a2',
  croissant: '1555507036-ab1f4038808a',
  cookie: '1499636136210-6f4ee915583e',
  orange: '1547514701-42782101795e',
} as const;

type PhotoKey = keyof typeof PHOTOS;

const PRODUCT_CHANNELS: readonly SeedProductChannel[] = ['POS', 'QR', 'WEB'];

const CATEGORY_NAMES = ['Coffee', 'Non-coffee', 'Drinks', 'Desserts'] as const;

const INGREDIENTS: readonly SeedIngredient[] = [
  {
    name: 'Biji kopi',
    baseUnit: 'g',
    stock: 250,
    costPerBaseUnit: 180,
    minStock: 60,
    units: [{ name: 'kg', conversionFactor: 1_000 }],
  },
  {
    name: 'Susu segar',
    baseUnit: 'ml',
    stock: 1_000,
    costPerBaseUnit: 18,
    minStock: 300,
    units: [{ name: 'liter', conversionFactor: 1_000 }],
  },
  {
    name: 'Oat milk',
    baseUnit: 'ml',
    stock: 450,
    costPerBaseUnit: 45,
    minStock: 200,
    units: [{ name: 'liter', conversionFactor: 1_000 }],
  },
  {
    name: 'Sirup karamel',
    baseUnit: 'ml',
    stock: 300,
    costPerBaseUnit: 60,
    minStock: 100,
    units: [{ name: 'botol', conversionFactor: 750 }],
  },
  {
    name: 'Matcha bubuk',
    baseUnit: 'g',
    stock: 40,
    costPerBaseUnit: 600,
    minStock: 16,
    units: [{ name: 'kg', conversionFactor: 1_000 }],
  },
  {
    name: 'Coklat bubuk',
    baseUnit: 'g',
    stock: 120,
    costPerBaseUnit: 120,
    minStock: 50,
    units: [{ name: 'kg', conversionFactor: 1_000 }],
  },
  {
    name: 'Tonic water',
    baseUnit: 'ml',
    stock: 400,
    costPerBaseUnit: 22,
    minStock: 150,
    units: [{ name: 'botol', conversionFactor: 500 }],
  },
  {
    name: 'Jus jeruk',
    baseUnit: 'ml',
    stock: 300,
    costPerBaseUnit: 35,
    minStock: 100,
    units: [{ name: 'liter', conversionFactor: 1_000 }],
  },
  {
    name: 'Croissant mentah',
    baseUnit: 'pcs',
    stock: 10,
    costPerBaseUnit: 7_500,
    minStock: 4,
    units: [{ name: 'box', conversionFactor: 12 }],
  },
  {
    name: 'Cup dan tutup',
    baseUnit: 'pcs',
    stock: 60,
    costPerBaseUnit: 1_400,
    minStock: 20,
    units: [{ name: 'sleeve', conversionFactor: 50 }],
  },
];

const MODIFIERS: readonly SeedModifier[] = [
  {
    name: 'Extra shot',
    price: 5_000,
    effects: [{ mode: 'ADD', ingredient: 'Biji kopi', quantity: 18 }],
  },
  {
    name: 'Oat milk',
    price: 6_000,
    effects: [
      {
        mode: 'REPLACE',
        ingredient: 'Oat milk',
        quantity: 1,
        replaces: 'Susu segar',
      },
    ],
  },
];

const PRODUCTS: readonly SeedProduct[] = [
  {
    name: 'Americano',
    description: 'No sugar, less sugar',
    category: 'Coffee',
    price: 22_000,
    image: 'espresso',
    recipe: [
      { ingredient: 'Biji kopi', quantity: 18 },
      { ingredient: 'Cup dan tutup', quantity: 1 },
    ],
    modifiers: ['Extra shot'],
  },
  {
    name: 'Café Latte',
    description: 'Regular, oat milk',
    category: 'Coffee',
    price: 28_000,
    image: 'coffee',
    recipe: [
      { ingredient: 'Biji kopi', quantity: 18 },
      { ingredient: 'Susu segar', quantity: 150 },
      { ingredient: 'Cup dan tutup', quantity: 1 },
    ],
    modifiers: ['Oat milk', 'Extra shot'],
  },
  {
    name: 'Spanish Latte',
    description: 'Sweet creamy milk',
    category: 'Coffee',
    price: 32_000,
    image: 'coffee',
    recipe: [
      { ingredient: 'Biji kopi', quantity: 18 },
      { ingredient: 'Susu segar', quantity: 150 },
      { ingredient: 'Sirup karamel', quantity: 20 },
      { ingredient: 'Cup dan tutup', quantity: 1 },
    ],
    modifiers: ['Oat milk', 'Extra shot'],
  },
  {
    name: 'Caramel Latte',
    description: 'Caramel, regular',
    category: 'Coffee',
    price: 30_000,
    image: 'coffee',
    recipe: [
      { ingredient: 'Biji kopi', quantity: 18 },
      { ingredient: 'Susu segar', quantity: 150 },
      { ingredient: 'Sirup karamel', quantity: 25 },
      { ingredient: 'Cup dan tutup', quantity: 1 },
    ],
    modifiers: ['Oat milk', 'Extra shot'],
  },
  {
    name: 'Cappuccino',
    description: 'Espresso, milk foam',
    category: 'Coffee',
    price: 26_000,
    image: 'espresso',
    recipe: [
      { ingredient: 'Biji kopi', quantity: 18 },
      { ingredient: 'Susu segar', quantity: 120 },
      { ingredient: 'Cup dan tutup', quantity: 1 },
    ],
    modifiers: ['Extra shot'],
  },
  {
    name: 'Single Espresso',
    description: 'Single shot',
    category: 'Coffee',
    price: 18_000,
    image: 'espresso',
    recipe: [
      { ingredient: 'Biji kopi', quantity: 18 },
      { ingredient: 'Cup dan tutup', quantity: 1 },
    ],
    modifiers: [],
  },
  {
    name: 'Mocha',
    description: 'Chocolate, espresso',
    category: 'Non-coffee',
    price: 30_000,
    image: 'chocolate',
    recipe: [
      { ingredient: 'Coklat bubuk', quantity: 25 },
      { ingredient: 'Susu segar', quantity: 150 },
      { ingredient: 'Cup dan tutup', quantity: 1 },
    ],
    modifiers: ['Oat milk'],
  },
  {
    name: 'Matcha Latte',
    description: 'Matcha, fresh milk',
    category: 'Non-coffee',
    price: 32_000,
    image: 'matcha',
    recipe: [
      { ingredient: 'Matcha bubuk', quantity: 8 },
      { ingredient: 'Susu segar', quantity: 150 },
      { ingredient: 'Cup dan tutup', quantity: 1 },
    ],
    modifiers: ['Oat milk'],
  },
  {
    name: 'Orange Espresso Tonic',
    description: 'Orange, espresso, tonic',
    category: 'Drinks',
    price: 32_000,
    image: 'orange',
    recipe: [
      { ingredient: 'Biji kopi', quantity: 18 },
      { ingredient: 'Tonic water', quantity: 120 },
      { ingredient: 'Jus jeruk', quantity: 60 },
      { ingredient: 'Cup dan tutup', quantity: 1 },
    ],
    modifiers: [],
  },
  {
    name: 'Cold Brew Strawberry',
    description: 'Cold brew, strawberry',
    category: 'Drinks',
    price: 34_000,
    image: 'coffee',
    recipe: [],
    modifiers: [],
  },
  {
    name: 'Butter Croissant',
    description: 'Fresh baked pastry',
    category: 'Desserts',
    price: 24_000,
    image: 'croissant',
    recipe: [{ ingredient: 'Croissant mentah', quantity: 1 }],
    modifiers: [],
  },
  {
    name: 'Chocolate Cookies',
    description: 'Homemade cookies',
    category: 'Desserts',
    price: 18_000,
    image: 'cookie',
    recipe: [],
    modifiers: [],
    isTracked: false,
  },
  {
    name: 'Brown Sugar Latte',
    description: 'Brown sugar, milk',
    category: 'Coffee',
    price: 30_000,
    image: 'chocolate',
    recipe: [
      { ingredient: 'Biji kopi', quantity: 18 },
      { ingredient: 'Susu segar', quantity: 150 },
      { ingredient: 'Cup dan tutup', quantity: 1 },
    ],
    modifiers: [],
    channels: ['POS'],
  },
];

const TABLES: readonly SeedTable[] = Array.from({ length: 8 }, (_, index) => {
  const number = index + 1;
  return {
    name: `Meja ${String(number).padStart(2, '0')}`,
    area: number <= 5 ? 'INDOOR' : 'OUTDOOR',
    isActive: number !== 8,
  };
});

const STAFF: readonly SeedStaff[] = [
  { name: 'Pemilik', role: 'OWNER' },
  { name: 'Sari', role: 'MANAGER' },
  { name: 'Rina', role: 'CASHIER' },
  { name: 'Dimas', role: 'KITCHEN' },
];

// ASSUMPTION: lastNumber menyimpan nomor terakhir yang sudah dipakai.
// Nilai seed 1023/2000/3000 membuat order pertama menjadi POS-1024/QR-2001/WEB-3001.
const ORDER_SEQUENCES: readonly SeedSequence[] = [
  { channel: 'POS', lastNumber: 1_023 },
  { channel: 'TABLE_QR', lastNumber: 2_000 },
  { channel: 'WEBSITE', lastNumber: 3_000 },
];

interface SeedFeature {
  code: string;
  name: string;
  description: string;
}

interface SeedPlan {
  code: string;
  name: string;
  price: number;
  maxOutlets: number;
  maxStaff: number | null;
  maxProducts: number | null;
  features: readonly string[];
}

interface SeedDemoTenant {
  name: string;
  slug: string;
  ownerName: string;
  planCode: string;
  status: 'TRIAL' | 'ACTIVE' | 'OVERDUE' | 'SUSPENDED' | 'TERMINATED';
  periodDays?: number;
  trialDays?: number;
  notes?: string;
}

const FEATURES: readonly SeedFeature[] = [
  { code: 'hpp', name: 'Resep & HPP', description: 'Resep, HPP, margin, dan kapasitas.' },
  { code: 'qr', name: 'QR meja', description: 'Pemesanan pelanggan lewat QR meja.' },
  { code: 'kds', name: 'Layar dapur (KDS)', description: 'Antrean pesanan dapur.' },
  { code: 'web', name: 'Pesanan website', description: 'Pemesanan online lewat website.' },
  { code: 'crm', name: 'Data pelanggan (CRM)', description: 'Data pelanggan dan riwayat pesanan.' },
  { code: 'exp', name: 'Ekspor laporan', description: 'Ekspor data dan laporan.' },
];

const PLANS: readonly SeedPlan[] = [
  {
    code: 'STARTER',
    name: 'Starter',
    price: 99_000,
    maxOutlets: 1,
    maxStaff: 2,
    maxProducts: 50,
    features: [],
  },
  {
    code: 'GROWTH',
    name: 'Growth',
    price: 249_000,
    maxOutlets: 1,
    maxStaff: 6,
    maxProducts: 300,
    features: ['hpp', 'qr', 'kds', 'crm'],
  },
  {
    code: 'PRO',
    name: 'Pro',
    price: 499_000,
    maxOutlets: 3,
    maxStaff: null,
    maxProducts: null,
    features: ['hpp', 'qr', 'kds', 'web', 'crm', 'exp'],
  },
];

const DEMO_TENANTS: readonly SeedDemoTenant[] = [
  {
    name: 'Kopi Senja',
    slug: 'kopi-senja',
    ownerName: 'Andi Wijaya',
    planCode: 'GROWTH',
    status: 'ACTIVE',
    periodDays: 21,
  },
  {
    name: 'Warung Bu Tini',
    slug: 'warung-bu-tini',
    ownerName: 'Tini',
    planCode: 'STARTER',
    status: 'ACTIVE',
    periodDays: 15,
  },
  {
    name: 'Roti Pagi Bakery',
    slug: 'roti-pagi-bakery',
    ownerName: 'Maya',
    planCode: 'PRO',
    status: 'ACTIVE',
    periodDays: 64,
    notes: 'Minta tambah cabang kedua.',
  },
  {
    name: 'Es Teh Nusantara',
    slug: 'es-teh-nusantara',
    ownerName: 'Rudi',
    planCode: 'STARTER',
    status: 'OVERDUE',
    periodDays: -5,
  },
  {
    name: 'Dapur Mama',
    slug: 'dapur-mama',
    ownerName: 'Lina',
    planCode: 'GROWTH',
    status: 'TRIAL',
    trialDays: 8,
  },
  {
    name: 'Kedai Kopi Tuku',
    slug: 'kedai-kopi-tuku',
    ownerName: 'Yoga',
    planCode: 'GROWTH',
    status: 'OVERDUE',
    periodDays: -8,
  },
  {
    name: 'Bakmi Aceng',
    slug: 'bakmi-aceng',
    ownerName: 'Aceng',
    planCode: 'STARTER',
    status: 'SUSPENDED',
    periodDays: -24,
  },
  {
    name: 'Sate Pak Dhe',
    slug: 'sate-pak-dhe',
    ownerName: 'Dhe',
    planCode: 'GROWTH',
    status: 'TERMINATED',
    periodDays: -44,
    notes: 'Alasan berhenti: tutup usaha.',
  },
  {
    name: 'Latte Lab',
    slug: 'latte-lab',
    ownerName: 'Dewi',
    planCode: 'PRO',
    status: 'ACTIVE',
    periodDays: 90,
  },
  {
    name: 'Nasi Goreng Kebon',
    slug: 'nasi-goreng-kebon',
    ownerName: 'Bayu',
    planCode: 'STARTER',
    status: 'TRIAL',
    trialDays: 12,
  },
];

interface SeedBankAccount {
  bankName: string;
  accountNumber: string;
  accountHolderName: string;
  sortOrder: number;
}

// Nomor rekening di bawah adalah placeholder untuk pengembangan lokal.
// Ganti dengan rekening resmi lewat dashboard admin sebelum produksi.
const BANK_ACCOUNTS: readonly SeedBankAccount[] = [
  {
    bankName: 'BCA',
    accountNumber: '0000000000',
    accountHolderName: 'Nama Pemilik Toko',
    sortOrder: 1,
  },
  {
    bankName: 'Mandiri',
    accountNumber: '0000000000',
    accountHolderName: 'Nama Pemilik Toko',
    sortOrder: 2,
  },
];

function addDays(date: Date, days: number): Date {
  return new Date(date.getTime() + days * 86_400_000);
}

function imageUrl(key: PhotoKey): string {
  return `https://images.unsplash.com/photo-${PHOTOS[key]}?auto=format&fit=crop&w=500&q=80`;
}

function requireMapValue(map: Map<string, string>, key: string, label: string): string {
  const value = map.get(key);
  if (!value) {
    throw new Error(`${label} tidak ditemukan: ${key}`);
  }

  return value;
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
  const rawAdminRole = (process.env.ADMIN_BOOTSTRAP_ROLE || 'ADMIN').toUpperCase();
  const adminRole = (
    ['ADMIN', 'FINANCE', 'SUPPORT'].includes(rawAdminRole) ? rawAdminRole : 'ADMIN'
  ) as 'ADMIN' | 'FINANCE' | 'SUPPORT';

  const now = new Date();

  await prisma.$transaction(
    async (tx) => {
      const featureIds = new Map<string, string>();
      for (const feature of FEATURES) {
        const row = await tx.feature.upsert({
          where: { code: feature.code },
          update: {
            name: feature.name,
            description: feature.description,
          },
          create: {
            code: feature.code,
            name: feature.name,
            description: feature.description,
          },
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
            data: plan.features.map((featureCode) => ({
              planId: row.id,
              featureId: requireMapValue(featureIds, featureCode, 'Fitur'),
              enabled: true,
            })),
          });
        }
      }

      const primaryTenant = await tx.tenant.upsert({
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

      const tenantId = primaryTenant.id;
      const proPlanId = requireMapValue(planIds, 'PRO', 'Plan');

      await tx.subscription.upsert({
        where: { tenantId },
        update: {
          planId: proPlanId,
          currentPeriodStart: now,
          currentPeriodEnd: addDays(now, 30),
          cancelAtPeriodEnd: false,
        },
        create: {
          tenantId,
          planId: proPlanId,
          currentPeriodStart: now,
          currentPeriodEnd: addDays(now, 30),
        },
      });

      for (const demo of DEMO_TENANTS) {
        const planId = requireMapValue(planIds, demo.planCode, 'Plan demo');
        const trialEndsAt = demo.status === 'TRIAL' ? addDays(now, demo.trialDays ?? 14) : null;
        const subscriptionEndsAt =
          demo.status === 'TRIAL' ? trialEndsAt : addDays(now, demo.periodDays ?? 30);

        if (!subscriptionEndsAt) {
          throw new Error(`Tanggal langganan demo tidak valid: ${demo.slug}`);
        }

        const tenant = await tx.tenant.upsert({
          where: { slug: demo.slug },
          update: {
            name: demo.name,
            ownerName: demo.ownerName,
            status: demo.status,
            trialEndsAt,
            subscriptionEndsAt,
            suspendedAt: demo.status === 'SUSPENDED' ? addDays(now, -10) : null,
            terminatedAt: demo.status === 'TERMINATED' ? addDays(now, -7) : null,
            deleteAfter: demo.status === 'TERMINATED' ? addDays(subscriptionEndsAt, 60) : null,
            notes: demo.notes ?? '',
          },
          create: {
            name: demo.name,
            slug: demo.slug,
            ownerName: demo.ownerName,
            status: demo.status,
            trialEndsAt,
            subscriptionEndsAt,
            suspendedAt: demo.status === 'SUSPENDED' ? addDays(now, -10) : null,
            terminatedAt: demo.status === 'TERMINATED' ? addDays(now, -7) : null,
            deleteAfter: demo.status === 'TERMINATED' ? addDays(subscriptionEndsAt, 60) : null,
            notes: demo.notes ?? '',
          },
        });

        await tx.subscription.upsert({
          where: { tenantId: tenant.id },
          update: {
            planId,
            currentPeriodStart: addDays(subscriptionEndsAt, -30),
            currentPeriodEnd: subscriptionEndsAt,
            cancelAtPeriodEnd: false,
          },
          create: {
            tenantId: tenant.id,
            planId,
            currentPeriodStart: addDays(subscriptionEndsAt, -30),
            currentPeriodEnd: subscriptionEndsAt,
          },
        });
      }

      for (const account of BANK_ACCOUNTS) {
        const existing = await tx.bankAccount.findFirst({
          where: {
            bankName: account.bankName,
            accountNumber: account.accountNumber,
          },
        });

        if (existing) {
          await tx.bankAccount.update({
            where: { id: existing.id },
            data: {
              accountHolderName: account.accountHolderName,
              sortOrder: account.sortOrder,
              isActive: true,
            },
          });
        } else {
          await tx.bankAccount.create({
            data: {
              bankName: account.bankName,
              accountNumber: account.accountNumber,
              accountHolderName: account.accountHolderName,
              sortOrder: account.sortOrder,
              isActive: true,
            },
          });
        }
      }

      const store = await tx.store.upsert({
        where: { slug: DEFAULT_STORE_PROFILE.slug },
        update: {
          tenantId,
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
          tenantId,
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

      const storeId = store.id;

      await tx.storeSetting.upsert({
        where: { storeId },
        update: { tenantId, ...DEFAULT_STORE_SETTINGS },
        create: { tenantId, storeId, ...DEFAULT_STORE_SETTINGS },
      });

      await tx.receiptSetting.upsert({
        where: { storeId },
        update: { tenantId, ...DEFAULT_RECEIPT_SETTINGS },
        create: { tenantId, storeId, ...DEFAULT_RECEIPT_SETTINGS },
      });

      for (const hour of DEFAULT_STORE_HOURS) {
        await tx.storeHour.upsert({
          where: {
            storeId_dayOfWeek: {
              storeId,
              dayOfWeek: hour.dayOfWeek,
            },
          },
          update: {
            tenantId,
            isOpen: hour.isOpen,
            openTime: hour.openTime,
            closeTime: hour.closeTime,
          },
          create: {
            tenantId,
            storeId,
            dayOfWeek: hour.dayOfWeek,
            isOpen: hour.isOpen,
            openTime: hour.openTime,
            closeTime: hour.closeTime,
          },
        });
      }

      const categoryIds = new Map<string, string>();
      for (const [index, name] of CATEGORY_NAMES.entries()) {
        const category = await tx.category.upsert({
          where: { storeId_name: { storeId, name } },
          update: { tenantId, sortOrder: index },
          create: { tenantId, storeId, name, sortOrder: index },
        });
        categoryIds.set(name, category.id);
      }

      const ingredientIds = new Map<string, string>();
      for (const ingredientDefinition of INGREDIENTS) {
        const existingIngredient = await tx.ingredient.findUnique({
          where: { storeId_name: { storeId, name: ingredientDefinition.name } },
        });
        let ingredient;
        if (existingIngredient) {
          ingredient = await writeIngredientCost({
            client: tx,
            ingredient: {
              id: existingIngredient.id,
              tenantId,
              storeId,
              name: existingIngredient.name,
            },
            oldCost: Number(existingIngredient.costPerBaseUnit),
            newCost: ingredientDefinition.costPerBaseUnit,
            data: {
              baseUnit: ingredientDefinition.baseUnit,
              minStock: ingredientDefinition.minStock,
              isActive: true,
            },
            source: 'SEED',
            reason: 'Seed data contoh',
            actor: { staffId: null, name: 'Sistem' },
          });
        } else {
          ingredient = await createIngredientWithCost({
            client: tx,
            data: {
              tenantId,
              storeId,
              name: ingredientDefinition.name,
              baseUnit: ingredientDefinition.baseUnit,
              minStock: ingredientDefinition.minStock,
              currentStock: ingredientDefinition.stock,
              reservedStock: 0,
              isActive: true,
            },
            costPerBaseUnit: ingredientDefinition.costPerBaseUnit,
            source: 'SEED',
            reason: 'Seed data contoh',
            actor: { staffId: null, name: 'Sistem' },
          });
        }

        ingredientIds.set(ingredientDefinition.name, ingredient.id);

        for (const unit of ingredientDefinition.units) {
          await tx.ingredientUnit.upsert({
            where: {
              ingredientId_name: {
                ingredientId: ingredient.id,
                name: unit.name,
              },
            },
            update: { tenantId, conversionFactor: unit.conversionFactor },
            create: {
              tenantId,
              ingredientId: ingredient.id,
              name: unit.name,
              conversionFactor: unit.conversionFactor,
            },
          });
        }

        const openingMovement = await tx.stockMovement.findFirst({
          where: {
            ingredientId: ingredient.id,
            type: { in: ['OPENING', 'OPENING_BALANCE'] },
          },
          select: { id: true },
        });

        if (!openingMovement) {
          await tx.stockMovement.create({
            data: {
              tenantId,
              storeId,
              ingredientId: ingredient.id,
              type: 'OPENING_BALANCE',
              quantity: ingredient.currentStock,
              unitCost: ingredient.costPerBaseUnit,
              isPhysical: true,
              reference: '-',
              reason: 'Saldo awal berbasis nilai',
              actorName: 'Sistem',
            },
          });
        }
      }

      const openingInventoryValue = INGREDIENTS.reduce(
        (total, ingredient) => total + ingredient.stock * ingredient.costPerBaseUnit,
        0,
      );
      const openingEquity = await tx.ownerEquityEntry.findFirst({
        where: {
          tenantId,
          type: 'SETORAN_PERSEDIAAN_AWAL',
          voidedAt: null,
        },
        select: { id: true },
      });
      if (!openingEquity) {
        await tx.ownerEquityEntry.create({
          data: {
            tenantId,
            date: new Date(),
            type: 'SETORAN_PERSEDIAAN_AWAL',
            amount: openingInventoryValue,
            paymentMethod: 'LAINNYA',
            description: 'Setoran persediaan awal (seed)',
          },
        });
      }

      const modifierIds = new Map<string, string>();
      for (const modifierDefinition of MODIFIERS) {
        const modifier = await tx.modifier.upsert({
          where: { storeId_name: { storeId, name: modifierDefinition.name } },
          update: {
            tenantId,
            price: modifierDefinition.price,
            isActive: true,
          },
          create: {
            tenantId,
            storeId,
            name: modifierDefinition.name,
            price: modifierDefinition.price,
            isActive: true,
          },
        });

        modifierIds.set(modifierDefinition.name, modifier.id);

        await tx.modifierEffect.deleteMany({ where: { modifierId: modifier.id } });

        if (modifierDefinition.effects.length > 0) {
          await tx.modifierEffect.createMany({
            data: modifierDefinition.effects.map((effect) => ({
              tenantId,
              modifierId: modifier.id,
              ingredientId: requireMapValue(ingredientIds, effect.ingredient, 'Bahan modifier'),
              mode: effect.mode,
              quantity: effect.quantity,
              replacesIngredientId: effect.replaces
                ? requireMapValue(ingredientIds, effect.replaces, 'Bahan pengganti')
                : null,
            })),
          });
        }
      }

      for (const productDefinition of PRODUCTS) {
        const categoryId = requireMapValue(
          categoryIds,
          productDefinition.category,
          'Kategori produk',
        );
        const isTracked = productDefinition.isTracked ?? true;

        const product = await tx.product.upsert({
          where: { storeId_name: { storeId, name: productDefinition.name } },
          update: {
            tenantId,
            description: productDefinition.description,
            categoryId,
            price: productDefinition.price,
            imageUrl: imageUrl(productDefinition.image),
            isTracked,
            isActive: true,
          },
          create: {
            tenantId,
            storeId,
            categoryId,
            name: productDefinition.name,
            description: productDefinition.description,
            price: productDefinition.price,
            imageUrl: imageUrl(productDefinition.image),
            isTracked,
            isActive: true,
          },
        });

        const publishedChannels = productDefinition.channels ?? PRODUCT_CHANNELS;
        for (const channel of PRODUCT_CHANNELS) {
          const isPublished = publishedChannels.includes(channel);
          await tx.productChannelPublication.upsert({
            where: {
              productId_channel: {
                productId: product.id,
                channel,
              },
            },
            update: { tenantId, isPublished },
            create: {
              tenantId,
              productId: product.id,
              channel,
              isPublished,
            },
          });
        }

        await tx.recipeItem.deleteMany({ where: { productId: product.id } });
        if (productDefinition.recipe.length > 0) {
          await tx.recipeItem.createMany({
            data: productDefinition.recipe.map((item) => ({
              tenantId,
              productId: product.id,
              ingredientId: requireMapValue(ingredientIds, item.ingredient, 'Bahan resep'),
              quantity: item.quantity,
            })),
          });
        }

        await tx.productModifier.deleteMany({ where: { productId: product.id } });
        if (productDefinition.modifiers.length > 0) {
          await tx.productModifier.createMany({
            data: productDefinition.modifiers.map((modifierName) => ({
              tenantId,
              productId: product.id,
              modifierId: requireMapValue(modifierIds, modifierName, 'Modifier produk'),
            })),
          });
        }
      }

      for (const tableDefinition of TABLES) {
        const table = await tx.table.upsert({
          where: { storeId_name: { storeId, name: tableDefinition.name } },
          update: {
            tenantId,
            area: tableDefinition.area,
            isActive: tableDefinition.isActive,
          },
          create: {
            tenantId,
            storeId,
            name: tableDefinition.name,
            area: tableDefinition.area,
            isActive: tableDefinition.isActive,
          },
        });

        const activeToken = await tx.tableToken.findFirst({
          where: {
            tableId: table.id,
            revokedAt: null,
          },
          select: { id: true },
        });

        if (!activeToken) {
          await tx.tableToken.create({
            data: {
              tenantId,
              tableId: table.id,
              token: createRandomToken(16),
            },
          });
        }
      }

      for (const staffDefinition of STAFF) {
        const pinHash = await bcrypt.hash(seedPin, 10);
        const existing = await tx.staff.findUnique({
          where: { storeId_name: { storeId, name: staffDefinition.name } },
          select: { pinUpdatedAt: true },
        });

        await tx.staff.upsert({
          where: { storeId_name: { storeId, name: staffDefinition.name } },
          update: {
            tenantId,
            role: staffDefinition.role,
            isActive: true,
            ...(existing?.pinUpdatedAt
              ? {}
              : {
                  pinHash,
                  pinUpdatedAt: now,
                  mustChangePin: false,
                }),
          },
          create: {
            tenantId,
            storeId,
            name: staffDefinition.name,
            role: staffDefinition.role,
            pinHash,
            isActive: true,
            mustChangePin: false,
            pinUpdatedAt: now,
          },
        });
      }

      for (const channel of PRODUCT_CHANNELS) {
        await tx.channelSync.upsert({
          where: { storeId_channel: { storeId, channel } },
          update: { tenantId, status: 'OK', lastSyncedAt: now },
          create: { tenantId, storeId, channel, status: 'OK', lastSyncedAt: now },
        });
      }

      for (const sequence of ORDER_SEQUENCES) {
        await tx.orderSequence.upsert({
          where: {
            storeId_channel: {
              storeId,
              channel: sequence.channel,
            },
          },
          update: { tenantId },
          create: {
            tenantId,
            storeId,
            channel: sequence.channel,
            lastNumber: sequence.lastNumber,
          },
        });
      }

      if (adminEmail && adminPassword) {
        const passwordHash = await bcrypt.hash(adminPassword, 12);
        await tx.adminUser.upsert({
          where: { email: adminEmail },
          update: {
            name: adminName,
            role: adminRole,
            isActive: true,
          },
          create: {
            email: adminEmail,
            name: adminName,
            passwordHash,
            role: adminRole,
            isActive: true,
          },
        });
      }
    },
    { timeout: 120_000 },
  );

  if (!adminEmail || !adminPassword) {
    process.stdout.write(
      'Admin bootstrap dilewati karena ADMIN_BOOTSTRAP_EMAIL/PASSWORD belum diisi.\n',
    );
  }

  process.stdout.write('Seed selesai.\n');
}

main()
  .then(async () => {
    await prisma.$disconnect();
  })
  .catch(async (error: unknown) => {
    console.error(error);
    await prisma.$disconnect();
    process.exit(1);
  });
