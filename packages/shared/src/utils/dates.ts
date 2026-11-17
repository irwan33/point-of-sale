import { DAY_LABELS } from '../constants/settings';
import type { HolidayValue, StoreHourValue, StoreOperatingStatus } from '../types/store';

const WEEKDAY_INDEX: Record<string, number> = {
  Mon: 0,
  Tue: 1,
  Wed: 2,
  Thu: 3,
  Fri: 4,
  Sat: 5,
  Sun: 6,
};

const MINUTES_PER_DAY = 24 * 60;
const MILLISECONDS_PER_DAY = 86_400_000;

export function timeToMinutes(time: string): number {
  const [hourPart, minutePart] = time.split(':');
  const hour = Number(hourPart ?? 0);
  const minute = Number(minutePart ?? 0);

  if (!Number.isFinite(hour) || !Number.isFinite(minute)) {
    return 0;
  }

  return hour * 60 + minute;
}

export function minutesToTime(minutes: number): string {
  const normalized = ((Math.round(minutes) % MINUTES_PER_DAY) + MINUTES_PER_DAY) % MINUTES_PER_DAY;
  const hour = Math.floor(normalized / 60);
  const minute = normalized % 60;

  return `${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}`;
}

export function getDayIndex(date: Date, timeZone: string): number {
  const weekday = new Intl.DateTimeFormat('en-US', {
    weekday: 'short',
    timeZone,
  }).format(date);

  return WEEKDAY_INDEX[weekday] ?? 0;
}

export function getLocalDateISO(date: Date, timeZone: string): string {
  return new Intl.DateTimeFormat('en-CA', {
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    timeZone,
  }).format(date);
}

export function getLocalMinutes(date: Date, timeZone: string): number {
  const parts = new Intl.DateTimeFormat('en-GB', {
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
    timeZone,
  }).formatToParts(date);

  const hour = Number(parts.find((part) => part.type === 'hour')?.value ?? '0');
  const minute = Number(parts.find((part) => part.type === 'minute')?.value ?? '0');

  return hour * 60 + minute;
}

export interface StoreScheduleInput {
  hours: readonly StoreHourValue[];
  holidays: readonly HolidayValue[];
  timeZone: string;
  now?: Date;
}

export function getTodayHours(input: StoreScheduleInput): StoreHourValue | undefined {
  const now = input.now ?? new Date();
  const dayIndex = getDayIndex(now, input.timeZone);
  return input.hours.find((hour) => hour.dayOfWeek === dayIndex);
}

export function isHoliday(input: StoreScheduleInput): boolean {
  const now = input.now ?? new Date();
  const today = getLocalDateISO(now, input.timeZone);
  return input.holidays.some((holiday) => holiday.date === today);
}

export function isStoreOpen(input: StoreScheduleInput): boolean {
  if (isHoliday(input)) {
    return false;
  }

  const today = getTodayHours(input);
  if (!today || !today.isOpen) {
    return false;
  }

  const now = input.now ?? new Date();
  const currentMinutes = getLocalMinutes(now, input.timeZone);
  const openMinutes = timeToMinutes(today.openTime);
  const closeMinutes = timeToMinutes(today.closeTime);

  if (openMinutes === closeMinutes) {
    return true;
  }

  if (openMinutes < closeMinutes) {
    return currentMinutes >= openMinutes && currentMinutes < closeMinutes;
  }

  return currentMinutes >= openMinutes || currentMinutes < closeMinutes;
}

export function nextOpeningText(input: StoreScheduleInput): string {
  const now = input.now ?? new Date();
  const currentMinutes = getLocalMinutes(now, input.timeZone);

  for (let offset = 0; offset < 8; offset += 1) {
    const probe = new Date(now.getTime() + offset * MILLISECONDS_PER_DAY);
    const localDate = getLocalDateISO(probe, input.timeZone);

    if (input.holidays.some((holiday) => holiday.date === localDate)) {
      continue;
    }

    const dayIndex = getDayIndex(probe, input.timeZone);
    const day = input.hours.find((hour) => hour.dayOfWeek === dayIndex);
    if (!day || !day.isOpen) {
      continue;
    }

    if (offset === 0 && currentMinutes >= timeToMinutes(day.openTime)) {
      continue;
    }

    const label = offset === 0 ? 'hari ini' : offset === 1 ? 'besok' : DAY_LABELS[dayIndex];
    return `${label} pukul ${day.openTime}`;
  }

  return 'segera';
}

export function getStoreOperatingStatus(input: StoreScheduleInput): StoreOperatingStatus {
  const open = isStoreOpen(input);
  const today = getTodayHours(input);

  return {
    isOpen: open,
    todayCloseTime: today?.isOpen ? today.closeTime : null,
    nextOpeningText: open ? null : nextOpeningText(input),
  };
}

export function formatTimeID(date: Date, timeZone: string): string {
  return new Intl.DateTimeFormat('id-ID', {
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
    timeZone,
  }).format(date);
}

export function formatDateTimeID(date: Date, timeZone: string): string {
  return new Intl.DateTimeFormat('id-ID', {
    day: '2-digit',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
    timeZone,
  }).format(date);
}

export function formatDateID(date: Date, timeZone: string): string {
  return new Intl.DateTimeFormat('id-ID', {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    year: 'numeric',
    timeZone,
  }).format(date);
}

export function formatDuration(totalSeconds: number): string {
  const safeSeconds = Math.max(0, Math.round(totalSeconds));
  const minutes = Math.floor(safeSeconds / 60);
  const seconds = safeSeconds % 60;
  return `${minutes}:${String(seconds).padStart(2, '0')}`;
}
