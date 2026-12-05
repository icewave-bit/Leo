import { describe, expect, it } from 'vitest';
import {
  clampLessonStart,
  formatLessonSlot,
  sameLessonSlot,
  shiftWeek,
  snapStartHours,
  weekRangeUtc,
} from './schedule';

/** 15-minute grid from WG_SNAP_MINUTES. */
const QUARTER = 0.25;

describe('snapStartHours', () => {
  it('leaves an exact quarter-hour on the grid', () => {
    expect(snapStartHours(0)).toBe(0);
    expect(snapStartHours(9)).toBe(9);
    expect(snapStartHours(9.25)).toBe(9.25);
    expect(snapStartHours(9.5)).toBe(9.5);
    expect(snapStartHours(9.75)).toBe(9.75);
  });

  it('rounds to the nearest 15 minutes', () => {
    expect(snapStartHours(9.1)).toBe(9);
    expect(snapStartHours(9.124)).toBe(9);
    expect(snapStartHours(9.125)).toBe(9.25);
    expect(snapStartHours(9.2)).toBe(9.25);
    expect(snapStartHours(9.37)).toBe(9.25);
    expect(snapStartHours(9.375)).toBe(9.5);
    expect(snapStartHours(9.4)).toBe(9.5);
    expect(snapStartHours(9.5) - snapStartHours(9.25)).toBe(QUARTER);
  });
});

describe('clampLessonStart', () => {
  it('snaps a start that still fits in the day', () => {
    expect(clampLessonStart(9.2, 1)).toBe(9.25);
    expect(clampLessonStart(22, 2)).toBe(22);
  });

  it('pulls the start back so the lesson ends at midnight', () => {
    expect(clampLessonStart(23, 1.5)).toBe(22.5);
    expect(clampLessonStart(23.9, 1)).toBe(23);
    expect(clampLessonStart(23.9, 0.5)).toBe(23.5);
    expect(clampLessonStart(23.9, 0.5) + 0.5).toBe(24);
  });

  it('does not start before midnight', () => {
    expect(clampLessonStart(-1, 1)).toBe(0);
    expect(clampLessonStart(-0.1, 1.5)).toBe(0);
  });
});

describe('formatLessonSlot', () => {
  it('formats a known Tuesday 09:30–11:00 slot', () => {
    expect(formatLessonSlot(1, 9.5, 1.5, [31, 1, 2, 3, 4, 5, 6])).toBe(
      'Вторник, 1 · 09:30–11:00',
    );
  });
});

describe('sameLessonSlot', () => {
  it('matches the same day when the start difference is under 0.001 hours', () => {
    expect(sameLessonSlot({ day: 2, start: 10 }, { day: 2, start: 10 })).toBe(true);
    expect(sameLessonSlot({ day: 2, start: 10 }, { day: 2, start: 10.0009 })).toBe(true);
    // 10.001 - 10 is 0.0009999999999994458 in IEEE-754, so it still counts as the same slot.
    expect(sameLessonSlot({ day: 2, start: 10 }, { day: 2, start: 10.001 })).toBe(true);
  });

  it('rejects a different day or a start at least 0.001 hours away', () => {
    expect(sameLessonSlot({ day: 2, start: 10 }, { day: 3, start: 10 })).toBe(false);
    expect(sameLessonSlot({ day: 0, start: 0 }, { day: 0, start: 0.001 })).toBe(false);
    expect(sameLessonSlot({ day: 2, start: 10 }, { day: 2, start: 10.002 })).toBe(false);
  });
});

describe('weekRangeUtc duration', () => {
  it('spans exactly 7 days from week-start midnight to the next week-start midnight', () => {
    const { from, to, weekStart } = weekRangeUtc(
      new Date('2026-08-31T12:00:00.000Z'),
      'monday',
      'UTC',
    );
    expect(weekStart.toISOString()).toBe('2026-08-31T00:00:00.000Z');
    expect(new Date(to).getTime() - new Date(from).getTime()).toBe(7 * 24 * 60 * 60 * 1000);
    expect(from).toBe('2026-08-31T00:00:00.000Z');
    expect(to).toBe('2026-09-07T00:00:00.000Z');
  });
});

describe('shiftWeek', () => {
  it('moves the week start by whole weeks and leaves the input date unchanged', () => {
    const start = new Date(Date.UTC(2026, 7, 31));
    expect(shiftWeek(start, 1).toISOString()).toBe('2026-09-07T00:00:00.000Z');
    expect(shiftWeek(start, -1).toISOString()).toBe('2026-08-24T00:00:00.000Z');
    expect(shiftWeek(start, 0).toISOString()).toBe(start.toISOString());
    expect(start.toISOString()).toBe('2026-08-31T00:00:00.000Z');
  });
});
