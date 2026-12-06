import type { ViewLesson } from './schedule';

export interface WeekRailStats {
  todayCount: number;
  completedCount: number;
  academicHours: number;
}

type RailLesson = Pick<ViewLesson, 'day' | 'status' | 'academicUnits'>;

export interface RailPersonalEvent {
  day: number;
  /** Start, hours from midnight. */
  start: number;
  durationMin: number;
  groupId: string;
}

/** Personal events from the chosen groups, added on top of lessons. */
export interface WeekRailPersonal {
  events: readonly RailPersonalEvent[];
  groupIds: readonly string[];
  academicHourMin: number;
  /** Hours from midnight in the tutor zone. */
  nowHours: number;
  /** False when the open week does not contain today. */
  todayInWeek: boolean;
  /** True when the open week is entirely before today. */
  weekIsPast: boolean;
}

export function formatWeekHours(hours: number): string {
  return hours.toLocaleString('ru-RU', { maximumFractionDigits: 1 });
}

function selectedPersonalEvents(
  personal: WeekRailPersonal | undefined,
): RailPersonalEvent[] {
  if (!personal || personal.groupIds.length === 0) return [];
  const ids = new Set(personal.groupIds);
  return personal.events.filter((event) => ids.has(event.groupId));
}

function personalEventEnded(
  event: RailPersonalEvent,
  todayDayIndex: number,
  personal: WeekRailPersonal,
): boolean {
  if (!personal.todayInWeek) return personal.weekIsPast;
  if (event.day < todayDayIndex) return true;
  if (event.day > todayDayIndex) return false;
  return event.start + event.durationMin / 60 <= personal.nowHours;
}

export function weekRailStats(
  lessons: RailLesson[],
  todayDayIndex: number,
  personal?: WeekRailPersonal,
): WeekRailStats {
  const events = selectedPersonalEvents(personal);
  const todayCount =
    lessons.filter((l) => l.day === todayDayIndex && l.status !== 'cancelled').length +
    (personal?.todayInWeek ? events.filter((event) => event.day === todayDayIndex).length : 0);
  const completedCount =
    lessons.filter((l) => l.status === 'completed').length +
    (personal
      ? events.filter((event) => personalEventEnded(event, todayDayIndex, personal)).length
      : 0);
  const lessonHours = lessons
    .filter((l) => l.status !== 'cancelled')
    .reduce((sum, l) => sum + l.academicUnits, 0);
  const academicHourMin = personal?.academicHourMin ?? 0;
  const personalHours =
    academicHourMin > 0
      ? events.reduce((sum, event) => sum + event.durationMin / academicHourMin, 0)
      : 0;

  return { todayCount, completedCount, academicHours: lessonHours + personalHours };
}
