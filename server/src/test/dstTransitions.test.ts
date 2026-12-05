import { describe, expect, it } from 'vitest';
import {
  dstInAppNoticeKey,
  dstReminderEntityId,
  nextDstTransition,
  offsetDeltaHours,
} from '../dstTransitions.js';

describe('nextDstTransition', () => {
  it('finds Europe/Berlin spring 2026 forward (+1h)', () => {
    const from = new Date('2026-03-22T12:00:00.000Z');
    const t = nextDstTransition('Europe/Berlin', from, 14);
    expect(t).not.toBeNull();
    expect(t!.fromOffsetMin).toBe(60);
    expect(t!.toOffsetMin).toBe(120);
    expect(offsetDeltaHours(t!.fromOffsetMin, t!.toOffsetMin)).toBe(1);
    // EU spring: last Sunday of March 01:00 UTC
    expect(t!.at.toISOString()).toBe('2026-03-29T01:00:00.000Z');
  });

  it('finds Europe/Berlin autumn 2026 back (−1h)', () => {
    const from = new Date('2026-10-18T12:00:00.000Z');
    const t = nextDstTransition('Europe/Berlin', from, 14);
    expect(t).not.toBeNull();
    expect(t!.fromOffsetMin).toBe(120);
    expect(t!.toOffsetMin).toBe(60);
    expect(offsetDeltaHours(t!.fromOffsetMin, t!.toOffsetMin)).toBe(-1);
    expect(t!.at.toISOString()).toBe('2026-10-25T01:00:00.000Z');
  });

  it('returns null for Europe/Moscow (no DST)', () => {
    const from = new Date('2026-03-01T00:00:00.000Z');
    expect(nextDstTransition('Europe/Moscow', from, 90)).toBeNull();
  });

  it('returns null when transition is beyond withinDays', () => {
    const from = new Date('2026-03-01T00:00:00.000Z');
    expect(nextDstTransition('Europe/Berlin', from, 7)).toBeNull();
  });
});

describe('dst ids', () => {
  it('dstReminderEntityId is stable UUID', () => {
    const at = new Date('2026-03-29T01:00:00.000Z');
    const a = dstReminderEntityId(42, 'Europe/Berlin', at);
    const b = dstReminderEntityId(42, 'Europe/Berlin', at);
    expect(a).toBe(b);
    expect(a).toMatch(
      /^[0-9a-f]{8}-[0-9a-f]{4}-5[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/,
    );
    expect(dstReminderEntityId(43, 'Europe/Berlin', at)).not.toBe(a);
  });

  it('dstInAppNoticeKey is order-independent', () => {
    const a = { zone: 'Europe/Berlin', at: new Date('2026-03-29T01:00:00.000Z') };
    const b = { zone: 'America/New_York', at: new Date('2026-03-08T07:00:00.000Z') };
    expect(dstInAppNoticeKey([a, b])).toBe(dstInAppNoticeKey([b, a]));
  });
});
