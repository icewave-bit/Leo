import { describe, expect, it } from 'vitest';
import type { AcademicUnits } from '../api/types';
import type { UiLessonStatus } from './schedule';
import { formatWeekHours, weekRailStats, type WeekRailPersonal } from './scheduleStats';

function lesson(day: number, status: UiLessonStatus, academicUnits: AcademicUnits) {
  return { day, status, academicUnits };
}

describe('weekRailStats', () => {
  it('returns zeros when there are no lessons', () => {
    expect(weekRailStats([], 0)).toEqual({
      todayCount: 0,
      completedCount: 0,
      academicHours: 0,
    });
  });

  it('excludes cancelled lessons from today and hours, and does not count them as completed', () => {
    const lessons = [
      lesson(1, 'cancelled', 2),
      lesson(1, 'planned', 1),
    ];

    expect(weekRailStats(lessons, 1)).toEqual({
      todayCount: 1,
      completedCount: 0,
      academicHours: 1,
    });
  });

  it('counts a completed lesson on another day toward completed and hours, not today', () => {
    const lessons = [lesson(3, 'completed', 1)];

    expect(weekRailStats(lessons, 0)).toEqual({
      todayCount: 0,
      completedCount: 1,
      academicHours: 1,
    });
  });

  it('sums mixed academic units of 1 and 2, excluding cancelled units', () => {
    const lessons = [
      lesson(0, 'planned', 1),
      lesson(0, 'completed', 2),
      lesson(2, 'completed', 1),
      lesson(0, 'cancelled', 2),
      lesson(4, 'planned', 2),
      lesson(4, 'cancelled', 1),
    ];

    expect(weekRailStats(lessons, 0)).toEqual({
      todayCount: 2,
      completedCount: 2,
      academicHours: 6,
    });
  });

  it('formats whole hours without a fraction and tenths with a comma', () => {
    expect(formatWeekHours(6)).toBe('6');
    expect(formatWeekHours(2.5)).toBe('2,5');
    expect(formatWeekHours(1.04)).toBe('1');
  });

  it('adds chosen personal groups to today, finished events, and academic hours', () => {
    const lessons = [lesson(0, 'planned', 1), lesson(1, 'completed', 2)];
    const personal: WeekRailPersonal = {
      events: [
        { day: 0, start: 9, durationMin: 90, groupId: 'work' },
        { day: 0, start: 18, durationMin: 60, groupId: 'work' },
        { day: 2, start: 11, durationMin: 45, groupId: 'family' },
      ],
      groupIds: ['work'],
      academicHourMin: 60,
      nowHours: 12,
      todayInWeek: true,
      weekIsPast: false,
    };

    expect(weekRailStats(lessons, 0, personal)).toEqual({
      todayCount: 3,
      completedCount: 2,
      academicHours: 1 + 2 + 90 / 60 + 60 / 60,
    });
  });

  it('counts a past week as finished and a future week as not today and not finished', () => {
    const personal: WeekRailPersonal = {
      events: [{ day: 3, start: 10, durationMin: 45, groupId: 'work' }],
      groupIds: ['work'],
      academicHourMin: 45,
      nowHours: 8,
      todayInWeek: false,
      weekIsPast: true,
    };

    expect(weekRailStats([], 0, personal)).toEqual({
      todayCount: 0,
      completedCount: 1,
      academicHours: 1,
    });

    expect(weekRailStats([], 0, { ...personal, weekIsPast: false })).toEqual({
      todayCount: 0,
      completedCount: 0,
      academicHours: 1,
    });
  });

  it('ignores personal events when no group is chosen', () => {
    const personal: WeekRailPersonal = {
      events: [{ day: 0, start: 9, durationMin: 60, groupId: 'work' }],
      groupIds: [],
      academicHourMin: 60,
      nowHours: 20,
      todayInWeek: true,
      weekIsPast: false,
    };

    expect(weekRailStats([lesson(0, 'planned', 1)], 0, personal)).toEqual({
      todayCount: 1,
      completedCount: 0,
      academicHours: 1,
    });
  });
});
