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
  it('converts a lessons wallet with a positive wallet rate and a lesson rate', () => {
    expect(walletChargeAmount('lessons', 20, 40, 1)).toBe((40 * 1) / 20);
    expect(walletChargeAmount('lessons', 20, 40, 2)).toBe((40 * 2) / 20);
    expect(walletChargeAmount('lessons', 15, 30, 1)).toBe(2);
    expect(walletChargeAmount('lessons', 15, 30, 2)).toBe(4);
  });

  it('returns academic units for a lessons wallet without a usable rate', () => {
    expect(walletChargeAmount('lessons', null, 40, 1)).toBe(1);
    expect(walletChargeAmount('lessons', null, 40, 2)).toBe(2);
    expect(walletChargeAmount('lessons', 0, 40, 1)).toBe(1);
    expect(walletChargeAmount('lessons', -5, 40, 2)).toBe(2);
    expect(walletChargeAmount('lessons', 20, null, 1)).toBe(1);
    expect(walletChargeAmount('lessons', 20, null, 2)).toBe(2);
  });

  it('charges lesson rate times units for a money wallet', () => {
    expect(walletChargeAmount('money', 20, 40, 1)).toBe(40);
    expect(walletChargeAmount('money', 20, 40, 2)).toBe(80);
    expect(walletChargeAmount('money', null, 25, 1)).toBe(25);
    expect(walletChargeAmount('money', null, 25, 2)).toBe(50);
  });

  it('returns null for a money wallet when the lesson rate is null', () => {
    expect(walletChargeAmount('money', 20, null, 1)).toBeNull();
    expect(walletChargeAmount('money', null, null, 2)).toBeNull();
  });
});

describe('formatWalletChargeSummary', () => {
  it('returns null when the charge amount is null', () => {
    expect(formatWalletChargeSummary('money', 20, null, 1, 'RUB')).toBeNull();
    expect(formatWalletChargeSummary('money', null, null, 2, 'EUR')).toBeNull();
  });

  it('returns a non-empty string that contains the amount', () => {
    const lessons = formatWalletChargeSummary('lessons', 20, 40, 2, 'RUB');
    expect(lessons).not.toBeNull();
    expect(lessons!.length).toBeGreaterThan(0);
    expect(lessons).toContain('4');

    const single = formatWalletChargeSummary('lessons', null, null, 1, 'RUB');
    expect(single).not.toBeNull();
    expect(single!.length).toBeGreaterThan(0);
    expect(single).toContain('1');

    const money = formatWalletChargeSummary('money', null, 40, 1, 'RUB');
    expect(money).not.toBeNull();
    expect(money!.length).toBeGreaterThan(0);
    expect(money).toContain('40');

    const doubleMoney = formatWalletChargeSummary('money', 10, 25, 2, 'EUR');
    expect(doubleMoney).not.toBeNull();
    expect(doubleMoney!.length).toBeGreaterThan(0);
    expect(doubleMoney).toContain('50');
  });
});
