import { describe, expect, it } from 'vitest';
import {
  formatWalletChargeSummary,
  isLessonPast,
  lessonEndUtcIso,
  walletChargeAmount,
} from './lessonBalance';

const START = '2026-03-10T10:00:00.000Z';
const DURATION_MIN = 60;

describe('lessonEndUtcIso', () => {
  it('adds duration minutes to the start instant', () => {
    const end = lessonEndUtcIso(START, DURATION_MIN);
    expect(end.toISOString()).toBe('2026-03-10T11:00:00.000Z');
    expect(lessonEndUtcIso(START, 90).toISOString()).toBe('2026-03-10T11:30:00.000Z');
  });
});

describe('isLessonPast', () => {
  const endMs = lessonEndUtcIso(START, DURATION_MIN).getTime();

  it('is false before the lesson ends', () => {
    expect(isLessonPast(START, DURATION_MIN, new Date(endMs - 1))).toBe(false);
  });

  it('is true exactly at the lesson end', () => {
    expect(isLessonPast(START, DURATION_MIN, new Date(endMs))).toBe(true);
  });

  it('is true after the lesson ends', () => {
    expect(isLessonPast(START, DURATION_MIN, new Date(endMs + 1))).toBe(true);
  });

  it('uses the supplied now instead of the current clock', () => {
    const customNow = new Date('2020-01-01T00:00:00.000Z');
    expect(isLessonPast(START, DURATION_MIN, customNow)).toBe(false);
    expect(isLessonPast('2019-12-31T22:00:00.000Z', 30, customNow)).toBe(true);
  });
});

describe('walletChargeAmount', () => {
  it('charges the attendee rate times academic hours', () => {
    expect(walletChargeAmount(40, 1)).toBe(40);
    expect(walletChargeAmount(40, 2)).toBe(80);
    expect(walletChargeAmount(25, 1)).toBe(25);
    expect(walletChargeAmount(25, 2)).toBe(50);
  });

  it('returns null when the rate is missing or not positive', () => {
    expect(walletChargeAmount(null, 1)).toBeNull();
    expect(walletChargeAmount(0, 2)).toBeNull();
    expect(walletChargeAmount(-5, 2)).toBeNull();
  });
});

describe('formatWalletChargeSummary', () => {
  it('returns null when the charge amount is null', () => {
    expect(formatWalletChargeSummary(null, 1, 'RUB')).toBeNull();
    expect(formatWalletChargeSummary(0, 2, 'EUR')).toBeNull();
  });

  it('returns the money amount', () => {
    const money = formatWalletChargeSummary(40, 1, 'RUB');
    expect(money).not.toBeNull();
    expect(money).toContain('40');

    const doubleMoney = formatWalletChargeSummary(25, 2, 'EUR');
    expect(doubleMoney).not.toBeNull();
    expect(doubleMoney).toContain('50');
  });
});
