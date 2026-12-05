import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest';
import { seriesSlotsInTimezone } from '../botReminders.js';
import { query } from '../db.js';
import { openSlotsInTimezone, type OpenSlotsDay } from '../openSlots.js';
import { isValidTimezone, resolveTimezone } from '../scheduleSlots.js';
import { setupTestDb, teardownTestDb } from './db.js';

const MOSCOW = 'Europe/Moscow';
const TOKYO = 'Asia/Tokyo';
const KOLKATA = 'Asia/Kolkata';
const NEW_YORK = 'America/New_York';

const h = (hours: number) => hours * 60;

function totalMinutes(days: readonly OpenSlotsDay[]): number {
  return days.reduce(
    (sum, d) => sum + d.ranges.reduce((s, r) => s + (r.endMinutes - r.startMinutes), 0),
    0,
  );
}

describe('isValidTimezone / resolveTimezone', () => {
  it('accepts only catalog IANA zones and rejects free text', () => {
    expect(isValidTimezone('Europe/Moscow')).toBe(true);
    expect(isValidTimezone('UTC')).toBe(true);
    expect(isValidTimezone('Asia/Kolkata')).toBe(true);
    expect(isValidTimezone('MSK')).toBe(false);
    expect(isValidTimezone('+3')).toBe(false);
    expect(isValidTimezone('Moscow')).toBe(false);
    expect(isValidTimezone('')).toBe(false);
  });

  it('falls back to the tutor zone when the stored value is outside the catalog', () => {
    expect(resolveTimezone('Asia/Tokyo', MOSCOW)).toBe('Asia/Tokyo');
    expect(resolveTimezone('MSK', MOSCOW)).toBe(MOSCOW);
    expect(resolveTimezone('', MOSCOW)).toBe(MOSCOW);
    expect(resolveTimezone(null, MOSCOW)).toBe(MOSCOW);
    expect(resolveTimezone(undefined, MOSCOW)).toBe(MOSCOW);
  });
});

describe('openSlotsInTimezone', () => {
  const tuesday: OpenSlotsDay = {
    date: '2026-09-01',
    weekday: 1,
    ranges: [
      { startMinutes: h(9), endMinutes: h(12) },
      { startMinutes: h(20), endMinutes: h(24) },
    ],
  };

  it('returns the tutor days untouched for a viewer in the same zone', () => {
    const empty: OpenSlotsDay = { date: '2026-09-02', weekday: 2, ranges: [] };
    expect(openSlotsInTimezone([tuesday, empty], MOSCOW, MOSCOW)).toEqual([tuesday, empty]);
  });

  it('moves late Moscow evening hours to the next Tokyo morning', () => {
    // 09–12 MSK = 06–09Z = 15–18 JST; 20–24 MSK = 17–21Z = 02–06 JST next day.
    expect(openSlotsInTimezone([tuesday], MOSCOW, TOKYO)).toEqual([
      { date: '2026-09-01', weekday: 1, ranges: [{ startMinutes: h(15), endMinutes: h(18) }] },
      { date: '2026-09-02', weekday: 2, ranges: [{ startMinutes: h(2), endMinutes: h(6) }] },
    ]);
  });

  it('splits a range at the viewer midnight', () => {
    const day: OpenSlotsDay = {
      date: '2026-09-01',
      weekday: 1,
      ranges: [{ startMinutes: h(16), endMinutes: h(24) }],
    };
    // 16–24 MSK = 22:00 JST → 06:00 JST next day.
    expect(openSlotsInTimezone([day], MOSCOW, TOKYO)).toEqual([
      { date: '2026-09-01', weekday: 1, ranges: [{ startMinutes: h(22), endMinutes: h(24) }] },
      { date: '2026-09-02', weekday: 2, ranges: [{ startMinutes: 0, endMinutes: h(6) }] },
    ]);
  });

  it('joins ranges that touch once regrouped into the viewer day', () => {
    const days: OpenSlotsDay[] = [
      { date: '2026-09-01', weekday: 1, ranges: [{ startMinutes: h(20), endMinutes: h(24) }] },
      { date: '2026-09-02', weekday: 2, ranges: [{ startMinutes: 0, endMinutes: h(2) }] },
    ];
    expect(openSlotsInTimezone(days, MOSCOW, TOKYO)).toEqual([
      { date: '2026-09-02', weekday: 2, ranges: [{ startMinutes: h(2), endMinutes: h(8) }] },
    ]);
  });

  it('keeps half-hour offsets instead of rounding to whole hours', () => {
    const day: OpenSlotsDay = {
      date: '2026-09-01',
      weekday: 1,
      ranges: [{ startMinutes: h(10), endMinutes: h(12) }],
    };
    // UTC+3 → UTC+5:30: 12:30–14:30.
    expect(openSlotsInTimezone([day], MOSCOW, KOLKATA)).toEqual([
      { date: '2026-09-01', weekday: 1, ranges: [{ startMinutes: 750, endMinutes: 870 }] },
    ]);
  });

  it('moves early Moscow hours to the previous New York evening', () => {
    const day: OpenSlotsDay = {
      date: '2026-09-01',
      weekday: 1,
      ranges: [{ startMinutes: h(6), endMinutes: h(8) }],
    };
    // 06–08 MSK = 03–05Z = 23:00 EDT Mon → 01:00 EDT Tue.
    expect(openSlotsInTimezone([day], MOSCOW, NEW_YORK)).toEqual([
      { date: '2026-08-31', weekday: 0, ranges: [{ startMinutes: h(23), endMinutes: h(24) }] },
      { date: '2026-09-01', weekday: 1, ranges: [{ startMinutes: 0, endMinutes: h(1) }] },
    ]);
  });

  it('never gains or loses free time', () => {
    const week: OpenSlotsDay[] = [
      tuesday,
      { date: '2026-09-02', weekday: 2, ranges: [{ startMinutes: 0, endMinutes: h(24) }] },
      { date: '2026-09-03', weekday: 3, ranges: [{ startMinutes: h(7), endMinutes: h(23) }] },
    ];
    for (const target of [TOKYO, KOLKATA, NEW_YORK, 'Pacific/Kiritimati', 'Pacific/Pago_Pago']) {
      expect(totalMinutes(openSlotsInTimezone(week, MOSCOW, target))).toBe(totalMinutes(week));
    }
  });
});

describe('seriesSlotsInTimezone', () => {
  const reference = new Date('2026-09-01T10:00:00.000Z');

  it('leaves the tutor pattern alone for a viewer in the same zone', () => {
    const slots = [{ weekdays: [0, 3], startMinutes: h(18) }];
    expect(seriesSlotsInTimezone(slots, MOSCOW, MOSCOW, reference)).toEqual(slots);
  });

  it('moves the weekday when the time crosses midnight for the viewer', () => {
    // Mon/Thu 22:00 MSK = Tue/Fri 04:00 JST.
    expect(
      seriesSlotsInTimezone([{ weekdays: [0, 3], startMinutes: h(22) }], MOSCOW, TOKYO, reference),
    ).toEqual([{ weekdays: [1, 4], startMinutes: h(4) }]);
    // Mon 01:00 MSK = Sun 18:00 EDT.
    expect(
      seriesSlotsInTimezone([{ weekdays: [0], startMinutes: h(1) }], MOSCOW, NEW_YORK, reference),
    ).toEqual([{ weekdays: [6], startMinutes: h(18) }]);
  });

  it('keeps half-hour viewer offsets', () => {
    expect(
      seriesSlotsInTimezone([{ weekdays: [0, 2], startMinutes: h(10) }], MOSCOW, KOLKATA, reference),
    ).toEqual([{ weekdays: [0, 2], startMinutes: 750 }]);
  });

  it('uses the week of the lesson, so a DST change on one side shifts the viewer time', () => {
    const slots = [{ weekdays: [0], startMinutes: h(10) }];
    // Berlin is UTC+1 in winter and UTC+2 in summer; Moscow is UTC+3 all year.
    expect(
      seriesSlotsInTimezone(slots, 'Europe/Berlin', MOSCOW, new Date('2026-01-14T10:00:00.000Z')),
    ).toEqual([{ weekdays: [0], startMinutes: h(12) }]);
    expect(
      seriesSlotsInTimezone(slots, 'Europe/Berlin', MOSCOW, new Date('2026-07-15T10:00:00.000Z')),
    ).toEqual([{ weekdays: [0], startMinutes: h(11) }]);
  });
});

describe('DATE columns stay calendar strings', () => {
  beforeAll(async () => {
    await setupTestDb();
  });

  beforeEach(async () => {
    await setupTestDb();
  });

  afterAll(async () => {
    await teardownTestDb();
  });

  it('returns YYYY-MM-DD for DATE values instead of a JS Date shifted by the process zone', async () => {
    const raw = await query<{ d: unknown }>(`SELECT DATE '2026-03-31' AS d`);
    expect(typeof raw.rows[0]?.d).toBe('string');
    expect(raw.rows[0]?.d).toBe('2026-03-31');
    expect(raw.rows[0]?.d instanceof Date).toBe(false);
  });
});
