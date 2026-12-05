import { describe, expect, it } from 'vitest';
import {
  computeWalletChargeAmount,
  isLessonEnded,
  lessonEndUtc,
  lessonOpenDebtAmount,
} from '../lessonBalance.js';

type LessonBalanceRow = Parameters<typeof lessonOpenDebtAmount>[0];

function lesson(patch: Partial<LessonBalanceRow> = {}): LessonBalanceRow {
  return {
    id: 'lesson-1',
    student_id: 'student-1',
    start_utc: new Date('2026-03-01T10:00:00.000Z'),
    duration_min: 60,
    academic_units: 1,
    status: 'completed',
    paid: false,
    balance_charged: true,
    balance_paid_applied: false,
    charge_prepaid_delta: '0',
    charge_debt_delta: '25',
    ...patch,
  };
}

describe('lessonEndUtc', () => {
  it('adds duration in minutes to the start instant', () => {
    const start = new Date('2026-03-01T10:00:00.000Z');
    expect(lessonEndUtc(start, 90).toISOString()).toBe('2026-03-01T11:30:00.000Z');
    expect(lessonEndUtc(start, 0).toISOString()).toBe('2026-03-01T10:00:00.000Z');
  });
});

describe('isLessonEnded', () => {
  const start = new Date('2026-03-01T10:00:00.000Z');
  const end = lessonEndUtc(start, 45);

  it('is false before the lesson end', () => {
    expect(isLessonEnded(start, 45, new Date(end.getTime() - 1))).toBe(false);
  });

  it('is true at the lesson end', () => {
    expect(isLessonEnded(start, 45, end)).toBe(true);
  });

  it('is true after the lesson end', () => {
    expect(isLessonEnded(start, 45, new Date(end.getTime() + 60_000))).toBe(true);
  });
});

describe('computeWalletChargeAmount', () => {
  it('converts a lessons wallet using both rates', () => {
    expect(computeWalletChargeAmount('lessons', 100, 50, 1)).toBe(0.5);
    expect(computeWalletChargeAmount('lessons', 1000, 1500, 2)).toBe(3);
  });

  it('falls back to academic units when the lessons wallet rate is not usable', () => {
    expect(computeWalletChargeAmount('lessons', null, 50, 1)).toBe(1);
    expect(computeWalletChargeAmount('lessons', 0, 50, 2)).toBe(2);
    expect(computeWalletChargeAmount('lessons', -10, 50, 2)).toBe(2);
    expect(computeWalletChargeAmount('lessons', 100, null, 2)).toBe(2);
  });

  it('charges money as lesson rate times units', () => {
    expect(computeWalletChargeAmount('money', 100, 40, 1)).toBe(40);
    expect(computeWalletChargeAmount('money', null, 40, 2)).toBe(80);
    expect(computeWalletChargeAmount('money', 100, 0, 2)).toBe(0);
  });

  it('returns null for money when the lesson rate is missing', () => {
    expect(computeWalletChargeAmount('money', 100, null, 1)).toBeNull();
    expect(computeWalletChargeAmount('money', null, null, 2)).toBeNull();
  });
});

describe('lessonOpenDebtAmount', () => {
  it('is 0 when the lesson was not charged', () => {
    expect(lessonOpenDebtAmount(lesson({ balance_charged: false, charge_debt_delta: '40' }))).toBe(
      0,
    );
  });

  it('is 0 when the charge has already been paid', () => {
    expect(
      lessonOpenDebtAmount(
        lesson({ balance_charged: true, balance_paid_applied: true, charge_debt_delta: '40' }),
      ),
    ).toBe(0);
  });

  it('returns the debt delta as a number, including a numeric string', () => {
    expect(lessonOpenDebtAmount(lesson({ charge_debt_delta: '12.5' }))).toBe(12.5);
    expect(lessonOpenDebtAmount(lesson({ charge_debt_delta: '0' }))).toBe(0);
  });
});
