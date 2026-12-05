import { describe, expect, it } from 'vitest';
import {
  layoutDayLessons,
  layoutDayTimedItems,
  timedRangesOverlap,
  weekGridLessonPositionStyle,
  weekGridOverlapAxis,
  type TimedGridItem,
} from './weekGridLayout';

/** Matches TIME_EPS in weekGridLayout.ts (not exported). */
const TIME_EPS = 0.001;

function item(id: string, start: number, dur: number): TimedGridItem {
  return { id, start, dur };
}

describe('timedRangesOverlap', () => {
  it('is true when ranges overlap by more than TIME_EPS', () => {
    const a = { start: 1, dur: 1 };
    const b = { start: 1.5, dur: 1 };
    expect(timedRangesOverlap(a, b)).toBe(true);
    expect(timedRangesOverlap(b, a)).toBe(true);
  });

  it('is false when ranges only touch or overlap by less than TIME_EPS', () => {
    const a = { start: 0, dur: 1 };
    const exactTouch = { start: 1, dur: 1 };
    const overlapInsideEps = { start: 1 - TIME_EPS / 2, dur: 1 };

    expect(timedRangesOverlap(a, exactTouch)).toBe(false);
    expect(timedRangesOverlap(exactTouch, a)).toBe(false);
    expect(timedRangesOverlap(a, overlapInsideEps)).toBe(false);
    expect(timedRangesOverlap(overlapInsideEps, a)).toBe(false);
  });

  it('is false when a gap remains between ranges', () => {
    const a = { start: 0, dur: 1 };
    const b = { start: 2, dur: 1 };
    expect(timedRangesOverlap(a, b)).toBe(false);
    expect(timedRangesOverlap(b, a)).toBe(false);
  });

  it('is true when one range contains the other', () => {
    const outer = { start: 0, dur: 10 };
    const inner = { start: 2, dur: 1 };
    expect(timedRangesOverlap(outer, inner)).toBe(true);
    expect(timedRangesOverlap(inner, outer)).toBe(true);
  });
});

describe('layoutDayTimedItems', () => {
  it('returns an empty map for an empty list', () => {
    expect(layoutDayTimedItems([])).toEqual(new Map());
  });

  it('puts non-overlapping items in column 0 with count 1', () => {
    const layout = layoutDayTimedItems([
      item('a', 0, 1),
      item('b', 2, 1),
    ]);

    expect(layout.get('a')).toEqual({ column: 0, columnCount: 1 });
    expect(layout.get('b')).toEqual({ column: 0, columnCount: 1 });
  });

  it('gives two overlapping items two columns', () => {
    const layout = layoutDayTimedItems([
      item('a', 0, 2),
      item('b', 1, 2),
    ]);

    expect(layout.get('a')).toEqual({ column: 0, columnCount: 2 });
    expect(layout.get('b')).toEqual({ column: 1, columnCount: 2 });
  });

  it('shares a column across a chain where only neighbors overlap', () => {
    // A overlaps B, B overlaps C, A does not overlap C.
    const layout = layoutDayTimedItems([
      item('a', 0, 2),
      item('b', 1, 2),
      item('c', 2.5, 1.5),
    ]);

    expect(timedRangesOverlap({ start: 0, dur: 2 }, { start: 2.5, dur: 1.5 })).toBe(false);
    expect(layout.get('a')).toEqual({ column: 0, columnCount: 2 });
    expect(layout.get('b')).toEqual({ column: 1, columnCount: 2 });
    expect(layout.get('c')).toEqual({ column: 0, columnCount: 2 });
  });
});

describe('layoutDayLessons', () => {
  it('delegates to layoutDayTimedItems', () => {
    const lessons = [
      item('a', 0, 2),
      item('b', 1, 2),
      item('c', 4, 1),
    ];
    expect(layoutDayLessons(lessons)).toEqual(layoutDayTimedItems(lessons));
    expect(layoutDayLessons([])).toEqual(layoutDayTimedItems([]));
  });
});

describe('weekGridOverlapAxis', () => {
  it('uses rows on compact and columns otherwise', () => {
    expect(weekGridOverlapAxis(true)).toBe('rows');
    expect(weekGridOverlapAxis(false)).toBe('columns');
    expect(weekGridOverlapAxis()).toBe('columns');
  });
});

describe('weekGridLessonPositionStyle', () => {
  const start = 9;
  const dur = 1.5;
  const pxPerHour = 48;
  const top = start * pxPerHour;
  const height = dur * pxPerHour - 4;

  it('returns numeric top and height when the item has a single column', () => {
    expect(top).toBe(432);
    expect(height).toBe(68);
    expect(weekGridLessonPositionStyle(undefined, { start, dur, pxPerHour })).toEqual({
      top,
      height,
    });
    expect(
      weekGridLessonPositionStyle({ column: 0, columnCount: 1 }, { start, dur, pxPerHour }),
    ).toEqual({ top, height });
  });

  it('returns side-by-side calc left and width for a multi-column layout', () => {
    expect(
      weekGridLessonPositionStyle(
        { column: 1, columnCount: 2 },
        { start, dur, pxPerHour },
      ),
    ).toEqual({
      top,
      height,
      left: 'calc(3px + ((100% - 6px - 2px) / 2) * 1 + 2px)',
      width: 'calc((100% - 6px - 2px) / 2)',
      right: 'auto',
    });
  });

  it('stacks rows by splitting height when the overlap axis is rows', () => {
    const rowH = height / 2;
    expect(
      weekGridLessonPositionStyle(
        { column: 1, columnCount: 2 },
        { start, dur, pxPerHour, axis: 'rows' },
      ),
    ).toEqual({
      top: top + rowH,
      height: rowH,
    });
  });
});
