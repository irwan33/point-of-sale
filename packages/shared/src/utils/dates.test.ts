import { describe, expect, it } from 'vitest';

import { DEFAULT_STORE_HOURS } from '../constants/defaults';
import type { StoreHourValue } from '../types/store';
import {
  formatDuration,
  getDayIndex,
  getLocalDateISO,
  getLocalMinutes,
  isStoreOpen,
  minutesToTime,
  nextOpeningText,
  timeToMinutes,
} from './dates';

const TIME_ZONE = 'Asia/Jakarta';

describe('time helpers', () => {
  it('converts between HH:mm and minutes', () => {
    expect(timeToMinutes('08:00')).toBe(480);
    expect(timeToMinutes('23:30')).toBe(1_410);
    expect(minutesToTime(480)).toBe('08:00');
    expect(minutesToTime(1_440)).toBe('00:00');
    expect(minutesToTime(90)).toBe('01:30');
  });

  it('formats durations', () => {
    expect(formatDuration(0)).toBe('0:00');
    expect(formatDuration(65)).toBe('1:05');
    expect(formatDuration(-4)).toBe('0:00');
  });
});

describe('store schedule', () => {
  const mondayEight = new Date('2024-01-01T01:00:00.000Z');
  const mondaySevenFiftyNine = new Date('2024-01-01T00:59:00.000Z');

  it('resolves the Monday-first day index and local date', () => {
    expect(getDayIndex(mondayEight, TIME_ZONE)).toBe(0);
    expect(getLocalDateISO(mondayEight, TIME_ZONE)).toBe('2024-01-01');
    expect(getLocalMinutes(mondayEight, TIME_ZONE)).toBe(480);
  });

  it('detects open and closed hours', () => {
    const base = {
      hours: DEFAULT_STORE_HOURS,
      holidays: [],
      timeZone: TIME_ZONE,
    };

    expect(isStoreOpen({ ...base, now: mondayEight })).toBe(true);
    expect(isStoreOpen({ ...base, now: mondaySevenFiftyNine })).toBe(false);
  });

  it('closes the store on a holiday', () => {
    expect(
      isStoreOpen({
        hours: DEFAULT_STORE_HOURS,
        holidays: [{ date: '2024-01-01', note: 'Libur nasional' }],
        timeZone: TIME_ZONE,
        now: mondayEight,
      }),
    ).toBe(false);
  });

  it('finds the next opening day', () => {
    const hours: StoreHourValue[] = DEFAULT_STORE_HOURS.map((hour) =>
      hour.dayOfWeek === 0
        ? { ...hour, isOpen: false }
        : hour.dayOfWeek === 1
          ? { ...hour, openTime: '09:00' }
          : hour,
    );

    expect(
      nextOpeningText({
        hours,
        holidays: [],
        timeZone: TIME_ZONE,
        now: mondayEight,
      }),
    ).toBe('besok pukul 09:00');
  });
});
