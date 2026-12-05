import { createHash } from 'node:crypto';
import { timezoneOffsetMinutes } from './timezones.js';

export const DST_NOTICE_LEAD_DAYS = 7;
export const DST_LESSON_HORIZON_AFTER_TRANSITION_DAYS = 14;

export type DstTransition = {
  at: Date;
  fromOffsetMin: number;
  toOffsetMin: number;
};

const MS_PER_HOUR = 60 * 60 * 1000;
const MS_PER_DAY = 24 * MS_PER_HOUR;

/** Next real offset change in `tz` within `withinDays` from `from`, or null. */
export function nextDstTransition(
  tz: string,
  from: Date = new Date(),
  withinDays: number = DST_NOTICE_LEAD_DAYS,
): DstTransition | null {
  const startOffset = timezoneOffsetMinutes(tz, from);
  if (startOffset == null) return null;

  const horizon = from.getTime() + withinDays * MS_PER_DAY;
  let prevOffset = startOffset;
  let prevAt = from.getTime();

  // Coarse scan: every 6 hours, then refine the first change hour-by-hour / minute.
  for (let t = from.getTime() + 6 * MS_PER_HOUR; t <= horizon + MS_PER_HOUR; t += 6 * MS_PER_HOUR) {
    const at = new Date(Math.min(t, horizon + MS_PER_HOUR));
    const offset = timezoneOffsetMinutes(tz, at);
    if (offset == null) return null;
    if (offset !== prevOffset) {
      const refined = refineTransition(tz, prevAt, at.getTime(), prevOffset, offset);
      if (refined && refined.at.getTime() <= horizon) return refined;
      return null;
    }
    prevOffset = offset;
    prevAt = at.getTime();
  }
  return null;
}

function refineTransition(
  tz: string,
  leftMs: number,
  rightMs: number,
  fromOffset: number,
  _toOffset: number,
): DstTransition | null {
  // Hour scan inside the coarse window.
  let hourBefore = leftMs;
  for (let t = leftMs; t <= rightMs; t += MS_PER_HOUR) {
    const offset = timezoneOffsetMinutes(tz, new Date(t));
    if (offset == null) return null;
    if (offset !== fromOffset) {
      // Minute scan in the previous hour → this hour.
      const minuteStart = Math.floor(hourBefore / 60_000) * 60_000;
      for (let m = minuteStart; m <= t; m += 60_000) {
        const at = new Date(m);
        const o = timezoneOffsetMinutes(tz, at);
        if (o == null) return null;
        if (o !== fromOffset) {
          return { at, fromOffsetMin: fromOffset, toOffsetMin: o };
        }
      }
      return { at: new Date(t), fromOffsetMin: fromOffset, toOffsetMin: offset };
    }
    hourBefore = t;
  }
  return null;
}

/** Stable UUID for telegram_sent_reminders.entity_id. */
export function dstReminderEntityId(
  telegramUserId: number,
  zone: string,
  transitionAt: Date,
): string {
  return deterministicUuid(`dst:${telegramUserId}:${zone}:${transitionAt.toISOString()}`);
}

/** Stable key for in-app dismiss (tutor-scoped). */
export function dstInAppNoticeKey(parts: ReadonlyArray<{ zone: string; at: Date }>): string {
  const sorted = [...parts]
    .map((p) => `${p.zone}|${p.at.toISOString()}`)
    .sort((a, b) => a.localeCompare(b));
  return createHash('sha256').update(sorted.join('\n')).digest('hex').slice(0, 40);
}

function deterministicUuid(input: string): string {
  const hash = createHash('sha1').update(input).digest();
  const bytes = Buffer.from(hash.subarray(0, 16));
  bytes[6] = (bytes[6]! & 0x0f) | 0x50;
  bytes[8] = (bytes[8]! & 0x3f) | 0x80;
  const hex = bytes.toString('hex');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20, 32)}`;
}

export function formatOffsetHours(offsetMin: number): string {
  const sign = offsetMin < 0 ? '−' : '+';
  const abs = Math.abs(offsetMin);
  const h = Math.floor(abs / 60);
  const m = abs % 60;
  return m === 0 ? `UTC${sign}${h}` : `UTC${sign}${h}:${String(m).padStart(2, '0')}`;
}

export function offsetDeltaHours(fromOffsetMin: number, toOffsetMin: number): number {
  return (toOffsetMin - fromOffsetMin) / 60;
}
