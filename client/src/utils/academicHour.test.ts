import { describe, expect, it } from 'vitest';
import type { AcademicUnits } from '../api/types';
import { durationMinFromUnits, lessonPrice } from './academicHour';

const HOURS = [45, 50, 60] as const;

describe('durationMinFromUnits', () => {
  it.each(HOURS.flatMap((hour) => [1, 2].map((units) => [hour, units as AcademicUnits, hour * units])))(
    '%i min hour × %i units = %i min',
    (hour, units, expected) => {
      expect(durationMinFromUnits(units, hour)).toBe(expected);
    },
  );
});

describe('lessonPrice', () => {
  it('multiplies the rate by academic units', () => {
    expect(lessonPrice(25, 1)).toBe(25);
    expect(lessonPrice(25, 2)).toBe(50);
    expect(lessonPrice(12.5, 2)).toBe(25);
  });

  it('is zero when the rate is zero', () => {
    expect(lessonPrice(0, 1)).toBe(0);
    expect(lessonPrice(0, 2)).toBe(0);
  });
});
