import { describe, expect, it } from 'vitest';
import type { AcademicUnits } from '../types.js';
import { durationMinFromUnits, inferAcademicUnits } from '../academicHour.js';

const HOURS = [45, 50, 60] as const;

describe('durationMinFromUnits', () => {
  it.each(HOURS.flatMap((hour) => [1, 2].map((units) => [hour, units as AcademicUnits, hour * units])))(
    '%i min hour × %i units = %i min',
    (hour, units, expected) => {
      expect(durationMinFromUnits(units, hour)).toBe(expected);
    },
  );
});

describe('inferAcademicUnits', () => {
  it.each([
    [45, 67, 68],
    [50, 74, 75],
    [60, 89, 90],
  ] as const)('%i min hour is 1 at %i min and 2 at %i min', (hour, below, at) => {
    expect(inferAcademicUnits(below, hour)).toBe(1);
    expect(inferAcademicUnits(at, hour)).toBe(2);
  });

  it.each(HOURS)('is 1 for one %i min hour and 2 for two', (hour) => {
    expect(inferAcademicUnits(hour, hour)).toBe(1);
    expect(inferAcademicUnits(hour * 2, hour)).toBe(2);
  });
});
