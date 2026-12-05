import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  minutesFromHours,
  minutesToTimeLabel,
  occurrenceDateForSlot,
  resolveRecurrenceStartDate,
  toggleWeekday,
} from './recurrence';

describe('minutesFromHours', () => {
  it('converts whole hours to minutes', () => {
    expect(minutesFromHours(0)).toBe(0);
    expect(minutesFromHours(2)).toBe(120);
  });

  it('converts fractional hours and rounds leftover minutes', () => {
    expect(minutesFromHours(1.5)).toBe(90);
    expect(minutesFromHours(9.25)).toBe(555);
    expect(minutesFromHours(2.75)).toBe(165);
    expect(minutesFromHours(10.1)).toBe(606);
    expect(minutesFromHours(1.9916666666666667)).toBe(120);
  });
});

describe('occurrenceDateForSlot', () => {
  it('adds the weekday offset to the UTC date of the week start', () => {
    const weekStart = new Date(Date.UTC(2026, 2, 2));
    expect(occurrenceDateForSlot(weekStart, 0)).toBe('2026-03-02');
    expect(occurrenceDateForSlot(weekStart, 3)).toBe('2026-03-05');
    expect(occurrenceDateForSlot(weekStart, 6)).toBe('2026-03-08');
  });

  it('rolls the calendar date into the next month', () => {
    const weekStart = new Date(Date.UTC(2026, 0, 28));
    expect(occurrenceDateForSlot(weekStart, 5)).toBe('2026-02-02');
  });
});

describe('resolveRecurrenceStartDate', () => {
  const weekStart = new Date(Date.UTC(2026, 10, 23));

  afterEach(() => {
    vi.useRealTimers();
  });

  function setToday(isoDate: string) {
    vi.useFakeTimers();
    vi.setSystemTime(new Date(`${isoDate}T12:00:00.000Z`));
  }

  it('returns the earliest selected day on or after today', () => {
    setToday('2026-11-25');
    expect(resolveRecurrenceStartDate(weekStart, [0, 4, 2], 'UTC')).toBe('2026-11-25');
  });

  it('picks the earlier calendar date when weekdays are unsorted', () => {
    setToday('2026-11-23');
    expect(resolveRecurrenceStartDate(weekStart, [4, 1], 'UTC')).toBe('2026-11-24');
  });

  it('moves to the earliest weekday of the next week when this week is over', () => {
    setToday('2026-11-28');
    expect(resolveRecurrenceStartDate(weekStart, [4, 1], 'UTC')).toBe('2026-12-01');
  });

  it('uses the timezone calendar date for today', () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-11-25T22:00:00.000Z'));
    expect(resolveRecurrenceStartDate(weekStart, [2], 'Europe/Moscow')).toBe('2026-12-02');
    expect(resolveRecurrenceStartDate(weekStart, [2], 'UTC')).toBe('2026-11-25');
  });
});

describe('toggleWeekday', () => {
  it('adds a weekday and returns sorted unique days', () => {
    expect(toggleWeekday([4, 1, 4], 2)).toEqual([1, 2, 4]);
  });

  it('removes a weekday when more than one is selected', () => {
    expect(toggleWeekday([0, 2, 4], 2)).toEqual([0, 4]);
    expect(toggleWeekday([3, 1, 3], 3)).toEqual([1]);
  });

  it('keeps the only selected weekday', () => {
    const only = [2];
    expect(toggleWeekday(only, 2)).toBe(only);
    const duplicated = [3, 3];
    expect(toggleWeekday(duplicated, 3)).toBe(duplicated);
  });
});

describe('minutesToTimeLabel', () => {
  it('pads hours and minutes', () => {
    expect(minutesToTimeLabel(0)).toBe('00:00');
    expect(minutesToTimeLabel(65)).toBe('01:05');
    expect(minutesToTimeLabel(23 * 60 + 59)).toBe('23:59');
  });

  it('does not wrap hours at 24', () => {
    expect(minutesToTimeLabel(24 * 60)).toBe('24:00');
  });
});
