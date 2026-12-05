import { describe, expect, it } from 'vitest';
import type { AcademicUnits } from '../api/types';
import type { UiLessonStatus } from './schedule';
import { weekRailStats } from './scheduleStats';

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
});
