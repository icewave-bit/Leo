import type { ViewLesson } from './schedule';

export interface WeekRailStats {
  todayCount: number;
  completedCount: number;
  academicHours: number;
}

type RailLesson = Pick<ViewLesson, 'day' | 'status' | 'academicUnits'>;

export function weekRailStats(lessons: RailLesson[], todayDayIndex: number): WeekRailStats {
  const todayCount = lessons.filter((l) => l.day === todayDayIndex && l.status !== 'cancelled').length;
  const completedCount = lessons.filter((l) => l.status === 'completed').length;
  const academicHours = lessons
    .filter((l) => l.status !== 'cancelled')
    .reduce((sum, l) => sum + l.academicUnits, 0);

  return { todayCount, completedCount, academicHours };
}
