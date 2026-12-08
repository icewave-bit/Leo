import {
  isDefaultBlocked,
  type DefaultBlockWindow,
  type SlotOverrideRow,
} from './scheduleBlocks.js';
import {
  addDaysToDateOnly,
  dateKeyInTz,
  localStartMinutes,
  parseDateOnly,
  wallClockToUtc,
  zonedWeekRangeUtc,
} from './scheduleSlots.js';
import type { WeekStartsOn } from './types.js';

export interface TimedOccupancy {
  startUtc: string | Date;
  durationMin: number;
}

export interface OpenSlotsDay {
  /** YYYY-MM-DD in the payload timezone */
  date: string;
  /** Calendar weekday Mon=0 … Sun=6 */
  weekday: number;
  /** Minutes from local midnight; end is exclusive (1440 = end of day). */
  ranges: Array<{ startMinutes: number; endMinutes: number }>;
}

function gridDayToCalendarDow(gridDay: number, weekStartsOn: WeekStartsOn): number {
  return weekStartsOn === 'monday' ? gridDay : (gridDay + 6) % 7;
}

function zonedHourParts(
  d: Date,
  timezone: string,
): { dateKey: string; hour: number; minute: number } {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: timezone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).formatToParts(d);
  const get = (type: string) => Number(parts.find((p) => p.type === type)?.value ?? 0);
  let hour = get('hour');
  if (hour === 24) hour = 0;
  const month = String(get('month')).padStart(2, '0');
  const day = String(get('day')).padStart(2, '0');
  return {
    dateKey: `${get('year')}-${month}-${day}`,
    hour,
    minute: get('minute'),
  };
}

function findOverride(
  overrides: readonly SlotOverrideRow[],
  weekday: number,
  startMinutes: number,
): SlotOverrideRow | undefined {
  return overrides.find((o) => o.weekday === weekday && o.start_minutes === startMinutes);
}

/** Hour is bookable: not blocked by default/override and not occupied. */
export function isHourOpen(
  hour: number,
  calendarWeekday: number,
  hasEvent: boolean,
  overrides: readonly SlotOverrideRow[],
  window: DefaultBlockWindow,
): boolean {
  const startMinutes = hour * 60;
  const override = findOverride(overrides, calendarWeekday, startMinutes);
  if (override) {
    if (override.blocked) return false;
    return !hasEvent;
  }
  if (hasEvent) return false;
  return !isDefaultBlocked(startMinutes, window);
}

function occupiedHoursByDate(
  events: readonly TimedOccupancy[],
  timezone: string,
): Map<string, Set<number>> {
  const map = new Map<string, Set<number>>();
  for (const event of events) {
    const start = event.startUtc instanceof Date ? event.startUtc : new Date(event.startUtc);
    const end = new Date(start.getTime() + event.durationMin * 60_000);
    // Walk in 30-min steps to catch partial-hour overlaps.
    for (let t = start.getTime(); t < end.getTime(); t += 30 * 60_000) {
      const { dateKey, hour, minute } = zonedHourParts(new Date(t), timezone);
      const set = map.get(dateKey) ?? new Set<number>();
      set.add(hour);
      // If event starts mid-hour, that hour is still occupied.
      if (minute > 0 || t === start.getTime()) {
        set.add(hour);
      }
      map.set(dateKey, set);
    }
    // Ensure last partial hour is marked (end exclusive).
    const endParts = zonedHourParts(new Date(end.getTime() - 1), timezone);
    const endSet = map.get(endParts.dateKey) ?? new Set<number>();
    endSet.add(endParts.hour);
    map.set(endParts.dateKey, endSet);
  }
  return map;
}

/**
 * Free hour ranges for the current week in tutor timezone.
 * Skips hidden calendar weekdays. Times only — no event titles.
 */
export function computeOpenSlotsForWeek(input: {
  now?: Date;
  timezone: string;
  weekStartsOn: WeekStartsOn;
  hiddenWeekdays?: readonly number[];
  blockWindow: DefaultBlockWindow;
  overrides: readonly SlotOverrideRow[];
  occupied: readonly TimedOccupancy[];
  /** Tutor-timezone dates (YYYY-MM-DD) with no bookable hours, e.g. tutor vacation. */
  lockedDates?: readonly string[];
}): OpenSlotsDay[] {
  const now = input.now ?? new Date();
  const hidden = new Set(input.hiddenWeekdays ?? []);
  const locked = new Set(input.lockedDates ?? []);
  const { from } = zonedWeekRangeUtc(now, input.timezone, input.weekStartsOn);
  const startKey = dateKeyInTz(from, input.timezone);
  const occupied = occupiedHoursByDate(input.occupied, input.timezone);

  const days: OpenSlotsDay[] = [];

  for (let gridDay = 0; gridDay < 7; gridDay++) {
    const date = addDaysToDateOnly(startKey, gridDay);
    const weekday = gridDayToCalendarDow(gridDay, input.weekStartsOn);
    if (hidden.has(weekday)) continue;

    const busy = occupied.get(date) ?? new Set<number>();
    const ranges: OpenSlotsDay['ranges'] = [];
    let rangeStart: number | null = null;
    const dayLocked = locked.has(date);

    for (let hour = 0; hour < 24; hour++) {
      const open = !dayLocked && isHourOpen(
        hour,
        weekday,
        busy.has(hour),
        input.overrides,
        input.blockWindow,
      );
      if (open) {
        if (rangeStart === null) rangeStart = hour;
      } else if (rangeStart !== null) {
        ranges.push({ startMinutes: rangeStart * 60, endMinutes: hour * 60 });
        rangeStart = null;
      }
    }
    if (rangeStart !== null) {
      ranges.push({ startMinutes: rangeStart * 60, endMinutes: 24 * 60 });
    }

    days.push({ date, weekday, ranges });
  }

  return days;
}

function wallMinutesToUtc(date: string, minutes: number, timezone: string): number {
  const { year, month, day } = parseDateOnly(date);
  return wallClockToUtc(year, month, day, Math.floor(minutes / 60), minutes % 60, timezone).getTime();
}

function calendarWeekday(date: string): number {
  const { year, month, day } = parseDateOnly(date);
  return (new Date(Date.UTC(year, month - 1, day)).getUTCDay() + 6) % 7;
}

/** Same free time, regrouped into calendar days and wall-clock minutes of `targetTz`. */
export function openSlotsInTimezone(
  days: readonly OpenSlotsDay[],
  sourceTz: string,
  targetTz: string,
): OpenSlotsDay[] {
  if (sourceTz === targetTz) return [...days];

  const byDate = new Map<string, OpenSlotsDay['ranges']>();
  for (const day of days) {
    for (const range of day.ranges) {
      let t = wallMinutesToUtc(day.date, range.startMinutes, sourceTz);
      const end = wallMinutesToUtc(day.date, range.endMinutes, sourceTz);
      while (t < end) {
        const date = dateKeyInTz(new Date(t), targetTz);
        const nextMidnight = wallMinutesToUtc(addDaysToDateOnly(date, 1), 0, targetTz);
        const segmentEnd = Math.min(end, nextMidnight);
        const startMinutes = localStartMinutes(new Date(t), targetTz);
        const endMinutes =
          segmentEnd === nextMidnight ? 24 * 60 : localStartMinutes(new Date(segmentEnd), targetTz);
        const ranges = byDate.get(date) ?? [];
        const last = ranges.at(-1);
        if (last && last.endMinutes === startMinutes) last.endMinutes = endMinutes;
        else ranges.push({ startMinutes, endMinutes });
        byDate.set(date, ranges);
        t = segmentEnd;
      }
    }
  }

  return [...byDate.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([date, ranges]) => ({ date, weekday: calendarWeekday(date), ranges }));
}

/** Helper for tests: wall-clock occupancy in a timezone. */
export function wallEvent(
  date: string,
  hour: number,
  durationMin: number,
  timezone: string,
): TimedOccupancy {
  const { year, month, day } = parseDateOnly(date);
  const start = wallClockToUtc(year, month, day, hour, 0, timezone);
  return { startUtc: start.toISOString(), durationMin };
}
