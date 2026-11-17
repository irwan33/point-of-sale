import type { Prisma, PrismaClient } from '@pos/db';

import { verifyPin } from './password';

export const MAX_PIN_ATTEMPTS = 5;

const PIN_LOCK_MINUTES = [15, 60, 24 * 60] as const;
const IP_WINDOW_MS = 15 * 60_000;
const IP_MAX_ATTEMPTS = Number(process.env.PIN_IP_MAX_ATTEMPTS ?? 10);

const ipAttempts = new Map<string, { count: number; resetAt: number }>();

export interface PinStaff {
  id: string;
  tenantId: string;
  storeId: string;
  name: string;
  pinHash: string;
  failedPinAttempts: number;
  lockedUntil: Date | null;
}

export interface PinCheckResult {
  valid: boolean;
  locked: boolean;
  ipLimited: boolean;
  lockMinutes?: number;
}

export function pinLockMinutes(attempts: number): number {
  const level = Math.floor(attempts / MAX_PIN_ATTEMPTS);
  if (level <= 0) return 0;
  return PIN_LOCK_MINUTES[Math.min(level - 1, PIN_LOCK_MINUTES.length - 1)]!;
}

function ipState(ip: string): { count: number; resetAt: number } {
  const now = Date.now();
  const current = ipAttempts.get(ip);
  if (!current || current.resetAt <= now) {
    const fresh = { count: 0, resetAt: now + IP_WINDOW_MS };
    ipAttempts.set(ip, fresh);
    return fresh;
  }
  return current;
}

export function pinIpLimited(ip: string): boolean {
  return ipState(ip).count >= IP_MAX_ATTEMPTS;
}

function recordIpFailure(ip: string): void {
  const state = ipState(ip);
  state.count += 1;
  ipAttempts.set(ip, state);
}

export function resetPinIp(ip: string): void {
  ipAttempts.delete(ip);
}

export async function verifyPinWithLockout(input: {
  client: Prisma.TransactionClient | PrismaClient;
  staff: PinStaff;
  pin: string;
  ip: string;
  source: string;
}): Promise<PinCheckResult> {
  const { client, staff, pin, ip, source } = input;

  if (pinIpLimited(ip)) {
    return { valid: false, locked: false, ipLimited: true };
  }

  if (staff.lockedUntil && staff.lockedUntil.getTime() > Date.now()) {
    return { valid: false, locked: true, ipLimited: false };
  }

  const valid = await verifyPin(pin, staff.pinHash);
  if (valid) {
    await client.staff.update({
      where: { id: staff.id },
      data: { failedPinAttempts: 0, lockedUntil: null },
    });
    return { valid: true, locked: false, ipLimited: false };
  }

  recordIpFailure(ip);
  const attempts = staff.failedPinAttempts + 1;
  const minutes = pinLockMinutes(attempts);
  const lockedUntil = minutes > 0 ? new Date(Date.now() + minutes * 60_000) : null;

  await client.staff.update({
    where: { id: staff.id },
    data: {
      failedPinAttempts: attempts,
      lockedUntil,
    },
  });

  if (minutes > 0) {
    await client.auditLog.create({
      data: {
        tenantId: staff.tenantId,
        storeId: staff.storeId,
        actorStaffId: staff.id,
        actorName: staff.name,
        action: `Akun ${staff.name} dikunci ${minutes} menit`,
        entityType: 'staff',
        entityId: staff.id,
        metadata: {
          source,
          ip,
          attempts,
          lockMinutes: minutes,
          lockedUntil: lockedUntil?.toISOString() ?? null,
        },
      },
    });
  }

  return {
    valid: false,
    locked: minutes > 0,
    ipLimited: false,
    lockMinutes: minutes,
  };
}
