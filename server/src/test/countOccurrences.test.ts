import { describe, expect, it } from 'vitest';
import { countOccurrences } from '../recurringSchedule.js';

const prefs = { timezone: 'UTC', week_starts_on: 'monday' as const };

/** Monday. Weekday 0 is Monday when the week starts on Monday. */
const start = '2030-06-03';

describe('countOccurrences', () => {
  it('counts one weekday through a 2-week horizon', () => {
    expect(countOccurrences(start, null, 1, [0], prefs, 2)).toBe(3);
  });

  it('counts two weekdays, dropping a later weekday past the horizon', () => {
    expect(countOccurrences(start, null, 1, [0, 2], prefs, 2)).toBe(5);
  });

  it('counts every second week', () => {
    expect(countOccurrences(start, null, 2, [0], prefs, 4)).toBe(3);
  });

  it('stops at an end date that is earlier than the horizon', () => {
    expect(countOccurrences(start, null, 1, [0], prefs, 4)).toBe(5);
    expect(countOccurrences(start, '2030-06-17', 1, [0], prefs, 4)).toBe(3);
  });

  it('returns 0 when no weekdays are selected', () => {
    expect(countOccurrences(start, null, 1, [], prefs, 2)).toBe(0);
    expect(countOccurrences(start, '2030-06-17', 1, [], prefs)).toBe(0);
  });
});
