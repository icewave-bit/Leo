import { describe, expect, it } from 'vitest';
import type { ScheduleSlotOverride } from '../api/types';
import type { ViewLesson, ViewPersonalEvent } from './schedule';
import {
  DEFAULT_BLOCK_WINDOW,
  blockedRangesByGridDay,
  findSlotOverride,
  hasEventInHour,
  hourToStartMinutes,
  isDefaultBlocked,
  isHourBlocked,
  isLessonSlotBlocked,
  isSlotOffHours,
  type BlockedRange,
} from './scheduleBlocks';

const OVERNIGHT = DEFAULT_BLOCK_WINDOW;
const SAME_DAY = { startMinutes: 13 * 60, endMinutes: 17 * 60 };
const NONE = { startMinutes: 22 * 60, endMinutes: 22 * 60 };

function lesson(day: number, start: number, dur: number): ViewLesson {
  return {
    id: 'lesson',
    studentId: 'student',
    startUtc: '2026-01-05T00:00:00.000Z',
    durationMin: dur * 60,
    day,
    start,
    dur,
    academicUnits: 1,
    status: 'planned',
    paid: false,
    balanceCharged: false,
    chargeDebtDelta: 0,
    balancePaidApplied: false,
    recurringScheduleId: null,
    type: 'solo',
    notes: null,
  };
}

function personalEvent(day: number, start: number, dur: number): ViewPersonalEvent {
  return {
    id: 'event',
    groupId: 'group',
    title: 'Gym',
    startUtc: '2026-01-05T00:00:00.000Z',
    durationMin: dur * 60,
    day,
    start,
    dur,
    notes: null,
    recurringPersonalScheduleId: null,
  };
}

function override(
  weekday: number,
  startMinutes: number,
  blocked: boolean,
): ScheduleSlotOverride {
  return { weekday, startMinutes, blocked };
}

describe('isDefaultBlocked', () => {
  it('blocks the overnight window 22:00–08:00, end exclusive', () => {
    expect(isDefaultBlocked(21)).toBe(false);
    expect(isDefaultBlocked(22)).toBe(true);
    expect(isDefaultBlocked(23)).toBe(true);
    expect(isDefaultBlocked(0)).toBe(true);
    expect(isDefaultBlocked(7)).toBe(true);
    expect(isDefaultBlocked(8)).toBe(false);
    expect(isDefaultBlocked(12, OVERNIGHT)).toBe(false);
  });

  it('blocks a same-day window from start inclusive to end exclusive', () => {
    expect(isDefaultBlocked(12, SAME_DAY)).toBe(false);
    expect(isDefaultBlocked(13, SAME_DAY)).toBe(true);
    expect(isDefaultBlocked(16, SAME_DAY)).toBe(true);
    expect(isDefaultBlocked(16.5, SAME_DAY)).toBe(true);
    expect(isDefaultBlocked(17, SAME_DAY)).toBe(false);
  });

  it('treats start equal to end as not blocked', () => {
    for (const hour of [0, 8, 12, 22, 23]) {
      expect(isDefaultBlocked(hour, NONE)).toBe(false);
    }
  });
});

describe('hourToStartMinutes', () => {
  it('converts a grid hour to minutes from midnight', () => {
    expect(hourToStartMinutes(0)).toBe(0);
    expect(hourToStartMinutes(8)).toBe(480);
    expect(hourToStartMinutes(22)).toBe(1320);
    expect(hourToStartMinutes(22.5)).toBe(1350);
  });
});

describe('hasEventInHour', () => {
  const lessons = [lesson(1, 9, 1.5), lesson(2, 14, 1)];
  const events = [personalEvent(1, 18, 2), personalEvent(3, 7, 1)];

  it('matches a lesson or personal event that overlaps the hour on that grid day', () => {
    expect(hasEventInHour(1, 9, lessons, events)).toBe(true);
    expect(hasEventInHour(1, 10, lessons, events)).toBe(true);
    expect(hasEventInHour(1, 18, lessons, events)).toBe(true);
    expect(hasEventInHour(1, 19, lessons, events)).toBe(true);
    expect(hasEventInHour(3, 7, lessons, events)).toBe(true);
  });

  it('excludes the exact end, the next hour, and other days', () => {
    expect(hasEventInHour(1, 11, lessons, events)).toBe(false);
    expect(hasEventInHour(1, 20, lessons, events)).toBe(false);
    expect(hasEventInHour(2, 9, lessons, events)).toBe(false);
    expect(hasEventInHour(4, 9, lessons, [])).toBe(false);
    expect(hasEventInHour(1, 9, [lesson(1, 9, 0)], [])).toBe(false);
  });
});

describe('findSlotOverride', () => {
  const overrides = [
    override(0, 12 * 60, true),
    override(6, 22 * 60, false),
    override(6, 22 * 60, true),
  ];

  it('returns the first override for the calendar weekday and start minutes', () => {
    expect(findSlotOverride(overrides, 0, 12 * 60)).toEqual(override(0, 12 * 60, true));
    expect(findSlotOverride(overrides, 6, 22 * 60)?.blocked).toBe(false);
  });

  it('returns undefined when weekday or start minutes differ', () => {
    expect(findSlotOverride(overrides, 1, 12 * 60)).toBeUndefined();
    expect(findSlotOverride(overrides, 0, 13 * 60)).toBeUndefined();
    expect(findSlotOverride([], 0, 0)).toBeUndefined();
  });
});

describe('isLessonSlotBlocked', () => {
  it('uses the override when one exists, ahead of events and the default window', () => {
    const lessons = [lesson(0, 22, 1)];
    expect(
      isLessonSlotBlocked(0, 22, 'monday', [override(0, 22 * 60, false)], lessons, []),
    ).toBe(false);
    expect(
      isLessonSlotBlocked(0, 22, 'monday', [override(0, 22 * 60, true)], lessons, []),
    ).toBe(true);
    expect(
      isLessonSlotBlocked(0, 12, 'monday', [override(0, 12 * 60, true)], [], []),
    ).toBe(true);
  });

  it('keeps a slot open when a lesson or personal event occupies it and there is no override', () => {
    expect(isLessonSlotBlocked(2, 23, 'monday', [], [lesson(2, 23, 1)], [])).toBe(false);
    expect(isLessonSlotBlocked(2, 7, 'monday', [], [], [personalEvent(2, 6.5, 1)])).toBe(false);
    expect(isLessonSlotBlocked(2, 23, 'monday', [], [lesson(3, 23, 1)], [])).toBe(true);
  });

  it('falls back to the default window', () => {
    expect(isLessonSlotBlocked(4, 22, 'monday', [], [], [])).toBe(true);
    expect(isLessonSlotBlocked(4, 10, 'monday', [], [], [])).toBe(false);
    expect(isLessonSlotBlocked(4, 14, 'monday', [], [], [], SAME_DAY)).toBe(true);
    expect(isLessonSlotBlocked(4, 22, 'monday', [], [], [], NONE)).toBe(false);
  });

  it('matches overrides by calendar weekday for Sunday-start weeks', () => {
    const sundayOpen = [override(6, 22 * 60, false)];
    expect(isLessonSlotBlocked(0, 22, 'sunday', sundayOpen, [], [])).toBe(false);
    expect(isLessonSlotBlocked(0, 22, 'monday', sundayOpen, [], [])).toBe(true);
    expect(isLessonSlotBlocked(6, 22, 'monday', sundayOpen, [], [])).toBe(false);
    expect(isLessonSlotBlocked(1, 22, 'sunday', sundayOpen, [], [])).toBe(true);
  });
});

describe('blockedRangesByGridDay', () => {
  it('merges the overnight default into morning and late-night ranges on every grid day', () => {
    const map = blockedRangesByGridDay('monday', [], [], []);
    const expected: BlockedRange[] = [
      { start: 0, end: 8 },
      { start: 22, end: 24 },
    ];
    for (let day = 0; day < 7; day++) {
      expect(map.get(day)).toEqual(expected);
    }
  });

  it('splits ranges around events and applies calendar-weekday overrides', () => {
    const map = blockedRangesByGridDay(
      'sunday',
      [override(6, 7 * 60, false), override(0, 12 * 60, true)],
      [lesson(0, 23, 1)],
      [personalEvent(2, 22, 2)],
    );

    expect(map.get(0)).toEqual([
      { start: 0, end: 7 },
      { start: 22, end: 23 },
    ]);
    expect(map.get(1)).toEqual([
      { start: 0, end: 8 },
      { start: 12, end: 13 },
      { start: 22, end: 24 },
    ]);
    expect(map.get(2)).toEqual([{ start: 0, end: 8 }]);
  });

  it('returns empty ranges when the window blocks nothing', () => {
    const map = blockedRangesByGridDay('monday', [], [], [], NONE);
    for (let day = 0; day < 7; day++) {
      expect(map.get(day)).toEqual([]);
    }
  });

  it('emits one same-day range', () => {
    const map = blockedRangesByGridDay('monday', [], [], [], SAME_DAY);
    expect(map.get(3)).toEqual([{ start: 13, end: 17 }]);
  });
});

describe('isHourBlocked', () => {
  const ranges: BlockedRange[] = [
    { start: 0, end: 8 },
    { start: 22, end: 24 },
  ];

  it('is false for an empty list', () => {
    expect(isHourBlocked(22, [])).toBe(false);
  });

  it('includes the start and excludes the end', () => {
    expect(isHourBlocked(0, ranges)).toBe(true);
    expect(isHourBlocked(7, ranges)).toBe(true);
    expect(isHourBlocked(7.5, ranges)).toBe(true);
    expect(isHourBlocked(8, ranges)).toBe(false);
    expect(isHourBlocked(21, ranges)).toBe(false);
    expect(isHourBlocked(22, ranges)).toBe(true);
    expect(isHourBlocked(23.5, ranges)).toBe(true);
  });
});

describe('isSlotOffHours', () => {
  const blockedByDay = new Map<number, BlockedRange[]>([
    [
      1,
      [
        { start: 0, end: 8 },
        { start: 22, end: 24 },
      ],
    ],
  ]);

  it('reads the blocked ranges for the grid day', () => {
    expect(isSlotOffHours(1, 7, blockedByDay)).toBe(true);
    expect(isSlotOffHours(1, 10, blockedByDay)).toBe(false);
    expect(isSlotOffHours(1, 22, blockedByDay)).toBe(true);
  });

  it('treats a missing day as open', () => {
    expect(isSlotOffHours(4, 23, blockedByDay)).toBe(false);
    expect(isSlotOffHours(0, 0, new Map())).toBe(false);
  });
});
