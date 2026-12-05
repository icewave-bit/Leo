import { describe, expect, it } from 'vitest';
import {
  addDaysToDateOnly,
  dateKeyInTz,
  diffDateKeys,
  fmtDateKey,
  parseDateKey,
  parseIsoDateOnly,
  todayDateKey,
  utcDateKey,
} from './dateKey';

describe('parseDateKey', () => {
  it('accepts a valid ISO date and rejects impossible calendar days', () => {
    expect(parseDateKey('2026-01-15')).toBe('2026-01-15');
    expect(parseDateKey(' 2026-02-28 ')).toBe('2026-02-28');
    expect(parseDateKey('2026-02-31')).toBeNull();
    expect(parseDateKey('2026-13-01')).toBeNull();
    expect(parseDateKey('2025-02-29')).toBeNull();
    expect(parseDateKey('2024-02-29')).toBe('2024-02-29');
  });

  it('reads day/month when the week starts on Monday and month/day on Sunday', () => {
    expect(parseDateKey('15/01/2026', 'monday')).toBe('2026-01-15');
    expect(parseDateKey('15.01.2026')).toBe('2026-01-15');
    expect(parseDateKey('15-01-26', 'monday')).toBe('2026-01-15');
    expect(parseDateKey('01/15/2026', 'sunday')).toBe('2026-01-15');
    expect(parseDateKey('01-15-26', 'sunday')).toBe('2026-01-15');
    expect(parseDateKey('31/02/2026')).toBeNull();
    expect(parseDateKey('02/31/2026', 'sunday')).toBeNull();
    expect(parseDateKey('not-a-date')).toBeNull();
    expect(parseDateKey('15/01')).toBeNull();
  });
});

describe('utcDateKey', () => {
  it('returns the UTC calendar day of a Date', () => {
    expect(utcDateKey(new Date(Date.UTC(2026, 0, 15, 0, 0, 0)))).toBe('2026-01-15');
    expect(utcDateKey(new Date('2026-01-15T23:30:00.000Z'))).toBe('2026-01-15');
    expect(utcDateKey(new Date('2026-01-16T00:00:00.000Z'))).toBe('2026-01-16');
  });
});

describe('parseIsoDateOnly', () => {
  it('splits a YYYY-MM-DD key into numeric parts', () => {
    expect(parseIsoDateOnly('2026-03-08')).toEqual({ year: 2026, month: 3, day: 8 });
  });
});

describe('addDaysToDateOnly', () => {
  it('rolls across month and year boundaries', () => {
    expect(addDaysToDateOnly('2026-01-31', 1)).toBe('2026-02-01');
    expect(addDaysToDateOnly('2026-01-31', 28)).toBe('2026-02-28');
    expect(addDaysToDateOnly('2024-02-28', 1)).toBe('2024-02-29');
    expect(addDaysToDateOnly('2024-02-28', 2)).toBe('2024-03-01');
    expect(addDaysToDateOnly('2025-02-28', 1)).toBe('2025-03-01');
    expect(addDaysToDateOnly('2026-12-31', 1)).toBe('2027-01-01');
    expect(addDaysToDateOnly('2026-03-15', 0)).toBe('2026-03-15');
  });

  it('subtracts days across month and year boundaries', () => {
    expect(addDaysToDateOnly('2026-03-01', -1)).toBe('2026-02-28');
    expect(addDaysToDateOnly('2024-03-01', -1)).toBe('2024-02-29');
    expect(addDaysToDateOnly('2026-01-01', -1)).toBe('2025-12-31');
    expect(addDaysToDateOnly('2026-01-15', -15)).toBe('2025-12-31');
  });
});

describe('dateKeyInTz', () => {
  it('maps one UTC instant to the previous New York date and the next Tokyo date', () => {
    const early = new Date('2026-01-15T04:30:00.000Z');
    expect(utcDateKey(early)).toBe('2026-01-15');
    expect(dateKeyInTz(early, 'America/New_York')).toBe('2026-01-14');
    expect(dateKeyInTz(early, 'Asia/Tokyo')).toBe('2026-01-15');

    const late = new Date('2026-01-15T16:30:00.000Z');
    expect(utcDateKey(late)).toBe('2026-01-15');
    expect(dateKeyInTz(late, 'America/New_York')).toBe('2026-01-15');
    expect(dateKeyInTz(late, 'Asia/Tokyo')).toBe('2026-01-16');
  });
});

describe('diffDateKeys', () => {
  it('counts whole UTC date-only days forward, backward, and across DST dates', () => {
    expect(diffDateKeys('2026-06-15', '2026-06-15')).toBe(0);
    expect(diffDateKeys('2026-06-15', '2026-06-18')).toBe(3);
    expect(diffDateKeys('2026-06-18', '2026-06-15')).toBe(-3);
    expect(diffDateKeys('2026-01-31', '2026-02-01')).toBe(1);
    expect(diffDateKeys('2026-12-31', '2027-01-02')).toBe(2);
    expect(diffDateKeys('2026-03-07', '2026-03-09')).toBe(2);
    expect(diffDateKeys('2026-11-01', '2026-10-31')).toBe(-1);
  });
});

describe('fmtDateKey', () => {
  it('orders day and month from the week start', () => {
    expect(fmtDateKey('2026-01-15', 'monday')).toBe('15/01/2026');
    expect(fmtDateKey('2026-01-15', 'sunday')).toBe('01/15/2026');
  });
});

describe('todayDateKey', () => {
  it('uses the tutor timezone, not the browser local calendar', () => {
    // 31 Mar 22:30 UTC is still March in New York and already April in Tokyo.
    const now = new Date('2026-03-31T22:30:00.000Z');
    expect(todayDateKey('America/New_York', now)).toBe('2026-03-31');
    expect(todayDateKey('Asia/Tokyo', now)).toBe('2026-04-01');
    expect(todayDateKey('Europe/Moscow', now)).toBe('2026-04-01');
  });
});
