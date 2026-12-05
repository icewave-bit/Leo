import { describe, expect, it } from 'vitest';
import {
  currentMonthKey,
  monthLabel,
  parseMonthKey,
  shiftMonthKey,
  toMonthKey,
} from './taxMonth';

describe('parseMonthKey', () => {
  it('splits a YYYY-MM key into numeric year and month', () => {
    expect(parseMonthKey('2026-03')).toEqual({ year: 2026, month: 3 });
    expect(parseMonthKey('2025-12')).toEqual({ year: 2025, month: 12 });
  });

  it('keeps only the year and month when extra segments are present', () => {
    expect(parseMonthKey('2026-03-15')).toEqual({ year: 2026, month: 3 });
  });

  it('defaults a missing month to 1 and leaves a non-numeric year as NaN', () => {
    expect(parseMonthKey('2026')).toEqual({ year: 2026, month: 1 });
    expect(parseMonthKey('')).toEqual({ year: 0, month: 1 });
    expect(parseMonthKey('bad')).toEqual({ year: Number.NaN, month: 1 });
    expect(parseMonthKey('2026-')).toEqual({ year: 2026, month: 0 });
  });
});

describe('toMonthKey', () => {
  it('pads the month to two digits', () => {
    expect(toMonthKey(2026, 1)).toBe('2026-01');
    expect(toMonthKey(2026, 3)).toBe('2026-03');
    expect(toMonthKey(2026, 12)).toBe('2026-12');
  });

  it('does not normalize an out-of-range month', () => {
    expect(toMonthKey(2026, 13)).toBe('2026-13');
  });
});

describe('currentMonthKey', () => {
  it('uses the calendar month in Europe/Moscow, which can be ahead of UTC', () => {
    const now = new Date('2025-12-31T22:00:00.000Z');
    expect(currentMonthKey('UTC', now)).toBe('2025-12');
    expect(currentMonthKey('Europe/Moscow', now)).toBe('2026-01');
  });

  it('uses the calendar month in Pacific/Kiritimati, which can be ahead of UTC', () => {
    const now = new Date('2025-12-31T10:00:00.000Z');
    expect(currentMonthKey('UTC', now)).toBe('2025-12');
    expect(currentMonthKey('Pacific/Kiritimati', now)).toBe('2026-01');
  });

  it('uses the calendar month in America/New_York, which can be behind UTC', () => {
    const now = new Date('2026-01-01T04:30:00.000Z');
    expect(currentMonthKey('UTC', now)).toBe('2026-01');
    expect(currentMonthKey('America/New_York', now)).toBe('2025-12');
  });

  it('returns the same month when the instant is midday in every zone', () => {
    const now = new Date('2026-06-15T12:00:00.000Z');
    expect(currentMonthKey('Europe/Moscow', now)).toBe('2026-06');
    expect(currentMonthKey('Pacific/Kiritimati', now)).toBe('2026-06');
    expect(currentMonthKey('America/New_York', now)).toBe('2026-06');
  });
});

describe('monthLabel', () => {
  it('capitalizes the Russian month name and appends the year', () => {
    expect(monthLabel('2026-01')).toBe('Январь 2026');
    expect(monthLabel('2026-03')).toBe('Март 2026');
    expect(monthLabel('2026-05')).toBe('Май 2026');
    expect(monthLabel('2026-12')).toBe('Декабрь 2026');
  });

  it('renders an empty month name when the month number is out of range', () => {
    expect(monthLabel('2026-00')).toBe(' 2026');
    expect(monthLabel('2026-13')).toBe(' 2026');
  });
});

describe('shiftMonthKey', () => {
  it('rolls December forward into January of the next year', () => {
    expect(shiftMonthKey('2025-12', 1)).toBe('2026-01');
  });

  it('rolls January backward into December of the previous year', () => {
    expect(shiftMonthKey('2026-01', -1)).toBe('2025-12');
  });

  it('shifts by a full year without changing the month', () => {
    expect(shiftMonthKey('2025-12', 12)).toBe('2026-12');
    expect(shiftMonthKey('2026-03', 12)).toBe('2027-03');
  });

  it('shifts thirteen months backward across two year boundaries', () => {
    expect(shiftMonthKey('2026-01', -13)).toBe('2024-12');
  });

  it('keeps the month inside the same year for a small delta', () => {
    expect(shiftMonthKey('2026-03', 1)).toBe('2026-04');
    expect(shiftMonthKey('2026-03', -1)).toBe('2026-02');
  });
});
