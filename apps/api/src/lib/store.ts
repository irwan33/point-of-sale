import {
  TIMEZONE_IANA,
  getStoreOperatingStatus,
  isStoreOpen,
  type StoreOperatingStatus,
  type TimezoneCode,
} from '@pos/shared';

import { channelDisabled, internalError, notFound, storeClosed } from './errors';
import { prisma } from './prisma';
import { storeInclude, type StoreWithConfig } from './query-types';
import { getTenantContext } from './tenant-context';
import { toTimezoneCode } from './time';

export async function getStoreContext(): Promise<StoreWithConfig> {
  const context = getTenantContext();
  let store: StoreWithConfig | null = null;

  if (context?.tenantId) {
    store = await prisma.store.findFirst({
      where: { tenantId: context.tenantId, isActive: true },
      include: storeInclude,
      orderBy: { createdAt: 'asc' },
    });
  }

  if (!store && context?.tenantSlug) {
    const tenant = await prisma.tenant.findUnique({
      where: { slug: context.tenantSlug },
      select: { id: true },
    });

    if (tenant) {
      store = await prisma.store.findFirst({
        where: { tenantId: tenant.id, isActive: true },
        include: storeInclude,
        orderBy: { createdAt: 'asc' },
      });
    }
  }

  if (!store) {
    throw notFound('Toko untuk tenant ini belum tersedia.');
  }

  if (!store.settings || !store.receiptSetting) {
    throw internalError('Pengaturan toko belum lengkap. Jalankan ulang seed.');
  }

  return store;
}

export async function getStoreId(): Promise<string> {
  const store = await getStoreContext();
  return store.id;
}

export function getStoreTimezone(store: StoreWithConfig): TimezoneCode {
  return toTimezoneCode(store.timezone);
}

export function storeScheduleInput(store: StoreWithConfig) {
  return {
    hours: store.hours.map((hour) => ({
      dayOfWeek: hour.dayOfWeek,
      isOpen: hour.isOpen,
      openTime: hour.openTime,
      closeTime: hour.closeTime,
    })),
    holidays: store.holidays.map((holiday) => ({
      date: holiday.date.toISOString().slice(0, 10),
      note: holiday.note,
    })),
    timeZone: TIMEZONE_IANA[getStoreTimezone(store)],
  };
}

export function getOperatingStatus(store: StoreWithConfig): StoreOperatingStatus {
  if (store.settings?.outletClosed) {
    return { isOpen: false, todayCloseTime: null, nextOpeningText: null };
  }
  return getStoreOperatingStatus(storeScheduleInput(store));
}

export function storeIsOpen(store: StoreWithConfig): boolean {
  return !store.settings?.outletClosed && isStoreOpen(storeScheduleInput(store));
}

// Tutup manual dari tombol Tutup outlet: menghentikan semua pemesanan (kasir, QR, website).
export function assertOutletOpen(store: StoreWithConfig): void {
  if (store.settings?.outletClosed) {
    throw storeClosed('Outlet sedang tutup. Pemesanan dibuka kembali setelah outlet dibuka.', getOperatingStatus(store));
  }
}

export function assertStoreOpen(store: StoreWithConfig): void {
  assertOutletOpen(store);
  if (!store.settings?.hoursEnabled) {
    return;
  }

  if (!storeIsOpen(store)) {
    const status = getOperatingStatus(store);
    throw storeClosed(
      `Toko sedang tutup. Pemesanan dibuka kembali ${status.nextOpeningText ?? 'segera'}.`,
      status,
    );
  }
}

export function assertChannelEnabled(store: StoreWithConfig, channel: 'QR' | 'WEB'): void {
  if (channel === 'QR' && !store.settings?.qrEnabled) {
    throw channelDisabled('Pemesanan QR meja sedang dinonaktifkan.');
  }

  if (channel === 'WEB' && !store.settings?.webEnabled) {
    throw channelDisabled('Website pemesanan sedang dinonaktifkan.');
  }
}
