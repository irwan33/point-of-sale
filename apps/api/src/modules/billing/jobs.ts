import type { Tenant } from '@pos/db';
import {
  INVOICE_REMINDER_DAYS,
  SUBSCRIPTION_GRACE_DAYS,
  SUBSCRIPTION_RETENTION_DAYS,
  SUBSCRIPTION_SUSPENSION_DAYS,
} from '@pos/shared';

import { getEnv } from '../../env';
import { clearEntitlementsCache } from '../../lib/entitlements';
import { Prisma, prismaAdmin } from '../../lib/prisma';
import { removeInvoiceProof } from '../../lib/storage';
import { addDays, generateInvoice, notify, startOfDay } from './invoice-service';

const LOCK_NAME = 'pos_billing_lifecycle';

export interface BillingLifecycleResult {
  skipped: boolean;
  overdueInvoices: number;
  remindersSent: number;
  tenantsOverdue: number;
  tenantsSuspended: number;
  tenantsTerminated: number;
  tenantsPurged: number;
  invoicesGenerated: number;
  scheduledChangesApplied: number;
  scheduledChangesFailed: number;
}

function serviceEndsAt(tenant: {
  status: Tenant['status'];
  trialEndsAt: Date | null;
  subscriptionEndsAt: Date | null;
  subscription: { currentPeriodEnd: Date } | null;
}): Date | null {
  return tenant.status === 'TRIAL'
    ? tenant.trialEndsAt
    : (tenant.subscription?.currentPeriodEnd ?? tenant.subscriptionEndsAt);
}

async function markOverdueInvoices(now: Date): Promise<{ overdue: number; reminders: number }> {
  const threshold = addDays(now, INVOICE_REMINDER_DAYS);
  const today = startOfDay(now);

  const invoices = await prismaAdmin.invoice.findMany({
    where: {
      status: { in: ['UNPAID', 'OVERDUE'] },
      dueAt: { lte: threshold },
      OR: [{ lastReminderAt: null }, { lastReminderAt: { lt: today } }],
    },
    include: { tenant: { select: { id: true, name: true } } },
    take: 200,
  });

  let overdue = 0;
  let reminders = 0;

  for (const invoice of invoices) {
    await prismaAdmin.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM invoices WHERE id = ${invoice.id} FOR UPDATE`;

      const current = await tx.invoice.findUnique({
        where: { id: invoice.id },
        select: { status: true, dueAt: true },
      });

      if (!current || (current.status !== 'UNPAID' && current.status !== 'OVERDUE')) {
        return;
      }

      if (current.dueAt < now && current.status === 'UNPAID') {
        await tx.invoice.update({
          where: { id: invoice.id },
          data: { status: 'OVERDUE', lastReminderAt: now, reminderCount: { increment: 1 } },
        });
        await notify(tx, {
          tenantId: invoice.tenantId,
          type: 'BILLING_REMINDER',
          title: `Tagihan ${invoice.invoiceNo} jatuh tempo`,
          message: `Tagihan paket ${invoice.planName} sebesar Rp ${Number(invoice.totalAmount).toLocaleString('id-ID')} telah melewati jatuh tempo. Segera unggah bukti pembayaran.`,
        });
        overdue += 1;
        return;
      }

      await tx.invoice.update({
        where: { id: invoice.id },
        data: { lastReminderAt: now, reminderCount: { increment: 1 } },
      });
      await notify(tx, {
        tenantId: invoice.tenantId,
        type: 'BILLING_REMINDER',
        title: `Pengingat tagihan ${invoice.invoiceNo}`,
        message: `Tagihan paket ${invoice.planName} sebesar Rp ${Number(invoice.totalAmount).toLocaleString('id-ID')} jatuh tempo pada ${current.dueAt.toLocaleDateString('id-ID')}.`,
      });
      reminders += 1;
    });
  }

  return { overdue, reminders };
}

async function transitionTenants(now: Date): Promise<{
  overdue: number;
  suspended: number;
  terminated: number;
}> {
  let overdue = 0;
  let suspended = 0;
  let terminated = 0;

  const activeTenants = await prismaAdmin.tenant.findMany({
    where: { status: { in: ['TRIAL', 'ACTIVE'] } },
    include: { subscription: { select: { currentPeriodEnd: true } } },
    take: 500,
  });

  for (const tenant of activeTenants) {
    const endsAt = serviceEndsAt(tenant);
    if (!endsAt || endsAt >= now) {
      continue;
    }

    const changed = await prismaAdmin.$transaction(async (tx) => {
      const updated = await tx.tenant.updateMany({
        where: { id: tenant.id, status: { in: ['TRIAL', 'ACTIVE'] } },
        data: { status: 'OVERDUE' },
      });

      if (updated.count === 0) {
        return false;
      }

      await notify(tx, {
        tenantId: tenant.id,
        type: 'SUBSCRIPTION_OVERDUE',
        title: 'Langganan jatuh tempo',
        message: `Langganan ${tenant.name} berakhir pada ${endsAt.toLocaleDateString('id-ID')}. Masa tenggang ${SUBSCRIPTION_GRACE_DAYS} hari masih mengizinkan transaksi.`,
      });
      return true;
    });

    if (changed) {
      clearEntitlementsCache(tenant.id);
      overdue += 1;
    }
  }

  const overdueTenants = await prismaAdmin.tenant.findMany({
    where: { status: 'OVERDUE' },
    include: { subscription: { select: { currentPeriodEnd: true } } },
    take: 500,
  });

  for (const tenant of overdueTenants) {
    const endsAt = serviceEndsAt(tenant);
    if (!endsAt || addDays(endsAt, SUBSCRIPTION_GRACE_DAYS) > now) {
      continue;
    }

    const changed = await prismaAdmin.$transaction(async (tx) => {
      const updated = await tx.tenant.updateMany({
        where: { id: tenant.id, status: 'OVERDUE' },
        data: { status: 'SUSPENDED', suspendedAt: now },
      });

      if (updated.count === 0) {
        return false;
      }

      await notify(tx, {
        tenantId: tenant.id,
        type: 'SUBSCRIPTION_SUSPENDED',
        title: 'Langganan ditangguhkan',
        message: `Masa tenggang ${SUBSCRIPTION_GRACE_DAYS} hari telah berakhir. Tenant masuk mode baca saja; pembayaran tetap dapat dilakukan.`,
      });
      return true;
    });

    if (changed) {
      clearEntitlementsCache(tenant.id);
      suspended += 1;
    }
  }

  const suspendedTenants = await prismaAdmin.tenant.findMany({
    where: { status: 'SUSPENDED', suspendedAt: { not: null } },
    include: { subscription: { select: { currentPeriodEnd: true } } },
    take: 500,
  });

  for (const tenant of suspendedTenants) {
    const suspendedAt = tenant.suspendedAt;
    if (!suspendedAt || addDays(suspendedAt, SUBSCRIPTION_SUSPENSION_DAYS) > now) {
      continue;
    }

    const endsAt = serviceEndsAt(tenant);
    const deleteAfter = endsAt ? addDays(endsAt, SUBSCRIPTION_RETENTION_DAYS) : null;

    const changed = await prismaAdmin.$transaction(async (tx) => {
      const updated = await tx.tenant.updateMany({
        where: { id: tenant.id, status: 'SUSPENDED' },
        data: {
          status: 'TERMINATED',
          terminatedAt: now,
          deleteAfter,
        },
      });

      if (updated.count === 0) {
        return false;
      }

      await notify(tx, {
        tenantId: tenant.id,
        type: 'SUBSCRIPTION_TERMINATED',
        title: 'Langganan berhenti',
        message:
          deleteAfter === null
            ? 'Langganan telah berhenti. Akses tenant ditutup.'
            : `Langganan telah berhenti. Data akan dihapus setelah ${deleteAfter.toLocaleDateString('id-ID')}.`,
      });
      return true;
    });

    if (changed) {
      clearEntitlementsCache(tenant.id);
      terminated += 1;
    }
  }

  return { overdue, suspended, terminated };
}

async function purgeExpiredTenants(now: Date): Promise<number> {
  const tenants = await prismaAdmin.tenant.findMany({
    where: { status: 'TERMINATED', deleteAfter: { lte: now } },
    take: 50,
  });

  let purged = 0;

  for (const tenant of tenants) {
    const proofs = await prismaAdmin.invoiceProof.findMany({
      where: { tenantId: tenant.id },
      select: { storageKey: true },
    });
    const storageKeys = proofs.map((proof) => proof.storageKey);

    await prismaAdmin.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM tenants WHERE id = ${tenant.id} FOR UPDATE`;

      await tx.invoiceProof.deleteMany({ where: { tenantId: tenant.id } });
      await tx.tenantNotification.deleteMany({ where: { tenantId: tenant.id } });
      await tx.staff.updateMany({
        where: { tenantId: tenant.id },
        data: { isActive: false, name: 'Staf dihapus', sessionVersion: { increment: 1 } },
      });
      await tx.store.updateMany({
        where: { tenantId: tenant.id },
        data: { isActive: false },
      });
      await tx.tenant.update({
        where: { id: tenant.id },
        data: {
          name: 'Tenant dihapus',
          slug: `deleted-${tenant.id.slice(0, 8)}-${tenant.id.slice(9, 13)}`,
          ownerName: '',
          notes: '',
          deleteAfter: null,
        },
      });
    });

    await Promise.all(storageKeys.map((key) => removeInvoiceProof(key).catch(() => undefined)));
    clearEntitlementsCache(tenant.id);
    purged += 1;
  }

  return purged;
}

async function generateRenewalInvoices(now: Date): Promise<number> {
  const env = getEnv();
  const leadThreshold = addDays(now, env.INVOICE_DUE_DAYS);

  const tenants = await prismaAdmin.tenant.findMany({
    where: {
      status: 'ACTIVE',
      subscription: { is: { currentPeriodEnd: { lte: leadThreshold } } },
    },
    include: { subscription: { select: { currentPeriodEnd: true } } },
    take: 200,
  });

  let generated = 0;

  for (const tenant of tenants) {
    const openInvoice = await prismaAdmin.invoice.findFirst({
      where: { tenantId: tenant.id, status: { in: ['UNPAID', 'PENDING_VERIFICATION', 'OVERDUE'] } },
      select: { id: true },
    });

    if (openInvoice) {
      continue;
    }

    const result = await generateInvoice({ tenantId: tenant.id });
    if (result.created) {
      generated += 1;
    }
  }

  return generated;
}

async function applyScheduledPlanChanges(now: Date): Promise<{ applied: number; failed: number }> {
  const changes = await prismaAdmin.scheduledPlanChange.findMany({
    where: { status: 'PENDING', effectiveAt: { lte: now } },
    include: { tenant: { select: { id: true, name: true } }, toPlan: true },
    take: 100,
  });

  let applied = 0;
  let failed = 0;

  for (const change of changes) {
    const outcome = await prismaAdmin.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM tenants WHERE id = ${change.tenantId} FOR UPDATE`;

      const [outlets, staff, products] = await Promise.all([
        tx.store.count({ where: { tenantId: change.tenantId, isActive: true } }),
        tx.staff.count({ where: { tenantId: change.tenantId, isActive: true } }),
        tx.product.count({ where: { tenantId: change.tenantId, isActive: true } }),
      ]);

      const violations: Array<{ resource: string; usage: number; limit: number }> = [];
      if (change.toPlan.maxOutlets !== null && outlets > change.toPlan.maxOutlets) {
        violations.push({ resource: 'outlets', usage: outlets, limit: change.toPlan.maxOutlets });
      }
      if (change.toPlan.maxStaff !== null && staff > change.toPlan.maxStaff) {
        violations.push({ resource: 'staff', usage: staff, limit: change.toPlan.maxStaff });
      }
      if (change.toPlan.maxProducts !== null && products > change.toPlan.maxProducts) {
        violations.push({
          resource: 'products',
          usage: products,
          limit: change.toPlan.maxProducts,
        });
      }

      if (violations.length > 0) {
        await tx.scheduledPlanChange.update({
          where: { id: change.id },
          data: {
            status: 'FAILED',
            failureReason: `Pemakaian melebihi batas paket ${change.toPlan.name}.`,
            violationDetails: violations,
            notifiedAt: now,
          },
        });
        await notify(tx, {
          tenantId: change.tenantId,
          type: 'GENERAL',
          title: 'Perubahan paket gagal diterapkan',
          message: `Penurunan ke paket ${change.toPlan.name} gagal karena pemakaian melebihi batas. Kurangi outlet, staf, atau produk lalu ajukan ulang.`,
        });
        return 'failed' as const;
      }

      await tx.subscription.update({
        where: { tenantId: change.tenantId },
        data: { planId: change.toPlanId },
      });
      await tx.scheduledPlanChange.update({
        where: { id: change.id },
        data: {
          status: 'APPLIED',
          notifiedAt: now,
          failureReason: null,
          violationDetails: Prisma.DbNull,
        },
      });
      await notify(tx, {
        tenantId: change.tenantId,
        type: 'GENERAL',
        title: 'Perubahan paket diterapkan',
        message: `Paket ${change.tenant.name} kini ${change.toPlan.name}.`,
      });
      return 'applied' as const;
    });

    clearEntitlementsCache(change.tenantId);
    if (outcome === 'applied') {
      applied += 1;
    } else {
      failed += 1;
    }
  }

  return { applied, failed };
}

export async function runBillingLifecycle(): Promise<BillingLifecycleResult> {
  return prismaAdmin.$transaction(
    async (tx) => {
      // MariaDB: GET_LOCK berlaku per koneksi (bukan per transaksi), jadi dilepas di finally.
      // shortcut: bila transaksi timeout, kunci tertinggal di koneksi pool itu dan job hanya dilewati sampai koneksi dipakai lagi.
      const lock = await tx.$queryRaw<Array<{ locked: bigint | number | null }>>`
        SELECT GET_LOCK(${LOCK_NAME}, 0) AS locked
      `;

      if (Number(lock[0]?.locked) !== 1) {
        return {
          skipped: true,
          overdueInvoices: 0,
          remindersSent: 0,
          tenantsOverdue: 0,
          tenantsSuspended: 0,
          tenantsTerminated: 0,
          tenantsPurged: 0,
          invoicesGenerated: 0,
          scheduledChangesApplied: 0,
          scheduledChangesFailed: 0,
        };
      }

      try {
        const now = new Date();
        const invoices = await markOverdueInvoices(now);
        const tenants = await transitionTenants(now);
        const tenantsPurged = await purgeExpiredTenants(now);
        const invoicesGenerated = await generateRenewalInvoices(now);
        const scheduled = await applyScheduledPlanChanges(now);

        return {
          skipped: false,
          overdueInvoices: invoices.overdue,
          remindersSent: invoices.reminders,
          tenantsOverdue: tenants.overdue,
          tenantsSuspended: tenants.suspended,
          tenantsTerminated: tenants.terminated,
          tenantsPurged,
          invoicesGenerated,
          scheduledChangesApplied: scheduled.applied,
          scheduledChangesFailed: scheduled.failed,
        };
      } finally {
        await tx.$queryRaw`SELECT RELEASE_LOCK(${LOCK_NAME})`;
      }
    },
    { timeout: 120_000, maxWait: 10_000 },
  );
}

export function startBillingJob(log: {
  info: (obj: unknown, msg?: string) => void;
  error: (obj: unknown, msg?: string) => void;
}): () => void {
  const env = getEnv();
  if (!env.BILLING_JOB_ENABLED) {
    return () => undefined;
  }

  const intervalMs = env.BILLING_JOB_INTERVAL_MINUTES * 60_000;
  let running = false;

  const tick = async () => {
    if (running) {
      return;
    }
    running = true;
    try {
      const result = await runBillingLifecycle();
      if (!result.skipped) {
        log.info(result, 'Siklus langganan dijalankan');
      }
    } catch (error) {
      log.error({ error }, 'Siklus langganan gagal');
    } finally {
      running = false;
    }
  };

  void tick();
  const timer = setInterval(() => void tick(), intervalMs);
  timer.unref?.();

  return () => clearInterval(timer);
}
