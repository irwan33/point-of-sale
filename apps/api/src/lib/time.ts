import { TIMEZONE_CODES, type TimezoneCode } from '@pos/shared';

const TIMEZONE_OFFSET_MINUTES: Record<TimezoneCode, number> = {
  WIB: 7 * 60,
  WITA: 8 * 60,
  WIT: 9 * 60,
};

const MILLISECONDS_PER_MINUTE = 60_000;
const MILLISECONDS_PER_DAY = 86_400_000;

export function localDateString(date: Date, timezone: TimezoneCode): string {
  return new Intl.DateTimeFormat('en-CA', {
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    timeZone: `${
      timezone === 'WIB' ? 'Asia/Jakarta' : timezone === 'WITA' ? 'Asia/Makassar' : 'Asia/Jayapura'
    }`,
  }).format(date);
}

export function toTimezoneCode(value: string): TimezoneCode {
  return (TIMEZONE_CODES as readonly string[]).includes(value) ? (value as TimezoneCode) : 'WIB';
}

export function timezoneOffsetMinutes(timezone: TimezoneCode): number {
  return TIMEZONE_OFFSET_MINUTES[timezone];
}

export function startOfLocalDay(date: Date, timezone: TimezoneCode): Date {
  const offset = timezoneOffsetMinutes(timezone);
  const shifted = new Date(date.getTime() + offset * MILLISECONDS_PER_MINUTE);

  return new Date(
    Date.UTC(shifted.getUTCFullYear(), shifted.getUTCMonth(), shifted.getUTCDate()) -
      offset * MILLISECONDS_PER_MINUTE,
  );
}

export function addDays(date: Date, days: number): Date {
  return new Date(date.getTime() + days * MILLISECONDS_PER_DAY);
}

export function startOfLocalDate(date: string, timezone: TimezoneCode): Date {
  const [yearPart, monthPart, dayPart] = date.split('-');
  const year = Number(yearPart ?? 0);
  const month = Number(monthPart ?? 1);
  const day = Number(dayPart ?? 1);
  const offset = timezoneOffsetMinutes(timezone);

  return new Date(Date.UTC(year, month - 1, day) - offset * MILLISECONDS_PER_MINUTE);
}

export function endOfLocalDateExclusive(date: string, timezone: TimezoneCode): Date {
  const [yearPart, monthPart, dayPart] = date.split('-');
  const year = Number(yearPart ?? 0);
  const month = Number(monthPart ?? 1);
  const day = Number(dayPart ?? 1);
  const offset = timezoneOffsetMinutes(timezone);

  return new Date(Date.UTC(year, month - 1, day + 1) - offset * MILLISECONDS_PER_MINUTE);
}

export function localDateRange(
  from: string | undefined,
  to: string | undefined,
  timezone: TimezoneCode,
): { gte?: Date; lt?: Date } {
  return {
    ...(from ? { gte: startOfLocalDate(from, timezone) } : {}),
    ...(to ? { lt: endOfLocalDateExclusive(to, timezone) } : {}),
  };
}

export function todayRange(timezone: TimezoneCode, now = new Date()): { gte: Date; lt: Date } {
  const gte = startOfLocalDay(now, timezone);
  return { gte, lt: addDays(gte, 1) };
}

export function formatLocalDateTime(date: Date, timezone: TimezoneCode): string {
  return new Intl.DateTimeFormat('id-ID', {
    day: '2-digit',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
    timeZone: `${
      timezone === 'WIB' ? 'Asia/Jakarta' : timezone === 'WITA' ? 'Asia/Makassar' : 'Asia/Jayapura'
    }`,
  }).format(date);
}
