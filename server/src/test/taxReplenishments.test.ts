import { describe, expect, it } from 'vitest';
import {
  formatTaxAmount,
  isTaxableIncomeMovement,
  isTaxableLessonPaid,
  isTaxableReplenish,
  lessonPaidDeltaAsMoney,
  monthBoundsDates,
  movementReceivedDate,
  occurredDateKey,
  replenishDeltaAsMoney,
  replenishTaxJournalNote,
  roundMoney,
} from '../taxReplenishments.js';

describe('roundMoney', () => {
  it('rounds half-up to two decimal places', () => {
    expect(roundMoney(1.234)).toBe(1.23);
    expect(roundMoney(1.235)).toBe(1.24);
    expect(roundMoney(10.126)).toBe(10.13);
    expect(roundMoney(10.124)).toBe(10.12);
  });

  it('rounds negative amounts with the same cent rule', () => {
    expect(roundMoney(-1.235)).toBe(-1.24);
    expect(roundMoney(-1.2)).toBe(-1.2);
  });

  it('collapses binary float noise and keeps whole amounts', () => {
    expect(roundMoney(0.1 + 0.2)).toBe(0.3);
    expect(roundMoney(10)).toBe(10);
    expect(roundMoney(0)).toBe(0);
  });
});

describe('formatTaxAmount', () => {
  it('prints whole amounts without decimals', () => {
    expect(formatTaxAmount(200)).toBe('200');
    expect(formatTaxAmount(0)).toBe('0');
    expect(formatTaxAmount(1.005)).toBe('1');
  });

  it('prints fractional amounts with two decimals', () => {
    expect(formatTaxAmount(10.1)).toBe('10.10');
    expect(formatTaxAmount(10.126)).toBe('10.13');
    expect(formatTaxAmount(-1.2)).toBe('-1.20');
  });
});

describe('isTaxableReplenish', () => {
  it('counts a replenish only when prepaid increases', () => {
    expect(isTaxableReplenish({ kind: 'replenish', prepaidDelta: 1 })).toBe(true);
    expect(isTaxableReplenish({ kind: 'replenish', prepaidDelta: 0.001 })).toBe(true);
    expect(isTaxableReplenish({ kind: 'replenish', prepaidDelta: 0 })).toBe(false);
    expect(isTaxableReplenish({ kind: 'replenish', prepaidDelta: -20 })).toBe(false);
  });

  it('ignores other movement kinds even with a positive prepaid delta', () => {
    for (const kind of ['manual', 'lesson_charge', 'lesson_paid', 'lesson_reverse'] as const) {
      expect(isTaxableReplenish({ kind, prepaidDelta: 10 })).toBe(false);
    }
  });
});

describe('isTaxableLessonPaid', () => {
  it('counts a lesson payment only when debt decreases', () => {
    expect(isTaxableLessonPaid({ kind: 'lesson_paid', debtDelta: -40 })).toBe(true);
    expect(isTaxableLessonPaid({ kind: 'lesson_paid', debtDelta: 0 })).toBe(false);
    expect(isTaxableLessonPaid({ kind: 'lesson_paid', debtDelta: 15 })).toBe(false);
  });

  it('ignores other movement kinds even when debt decreases', () => {
    for (const kind of ['replenish', 'manual', 'lesson_charge', 'lesson_reverse'] as const) {
      expect(isTaxableLessonPaid({ kind, debtDelta: -10 })).toBe(false);
    }
  });
});

describe('isTaxableIncomeMovement', () => {
  it('is true for a taxable replenish', () => {
    expect(
      isTaxableIncomeMovement({ kind: 'replenish', prepaidDelta: 50, debtDelta: 0 }),
    ).toBe(true);
  });

  it('is true for a taxable lesson payment', () => {
    expect(
      isTaxableIncomeMovement({ kind: 'lesson_paid', prepaidDelta: 0, debtDelta: -25 }),
    ).toBe(true);
  });

  it('is false when neither replenish nor settled debt qualifies', () => {
    expect(
      isTaxableIncomeMovement({ kind: 'replenish', prepaidDelta: 0, debtDelta: -25 }),
    ).toBe(false);
    expect(
      isTaxableIncomeMovement({ kind: 'lesson_paid', prepaidDelta: 50, debtDelta: 0 }),
    ).toBe(false);
    expect(
      isTaxableIncomeMovement({ kind: 'manual', prepaidDelta: 50, debtDelta: -25 }),
    ).toBe(false);
  });
});

describe('replenishDeltaAsMoney', () => {
  it('rounds a money balance and ignores the lesson rate', () => {
    expect(replenishDeltaAsMoney(10.126, 'money', null)).toBe(10.13);
    expect(replenishDeltaAsMoney(10.126, 'money', 0)).toBe(10.13);
    expect(replenishDeltaAsMoney(-1.239, 'money', 99)).toBe(-1.24);
    expect(replenishDeltaAsMoney(0.001, 'money', 100)).toBe(0);
  });

  it('converts lessons by the student rate and rounds to cents', () => {
    expect(replenishDeltaAsMoney(3, 'lessons', 25.555)).toBe(76.66);
    expect(replenishDeltaAsMoney(2.5, 'lessons', 3)).toBe(7.5);
  });

  it('returns null when a lesson rate is missing, zero, or negative', () => {
    expect(replenishDeltaAsMoney(4, 'lessons', null)).toBeNull();
    expect(replenishDeltaAsMoney(4, 'lessons', 0)).toBeNull();
    expect(replenishDeltaAsMoney(4, 'lessons', -10)).toBeNull();
  });
});

describe('lessonPaidDeltaAsMoney', () => {
  it('treats a negative debt delta as money received', () => {
    expect(lessonPaidDeltaAsMoney(-40, 'money', null)).toBe(40);
    expect(lessonPaidDeltaAsMoney(-1.239, 'money', 99)).toBe(1.24);
    expect(lessonPaidDeltaAsMoney(-3, 'lessons', 10.126)).toBe(30.38);
  });

  it('returns null when lessons have no usable rate', () => {
    expect(lessonPaidDeltaAsMoney(-2, 'lessons', null)).toBeNull();
    expect(lessonPaidDeltaAsMoney(-2, 'lessons', 0)).toBeNull();
  });

  it('returns null when debt does not decrease', () => {
    expect(lessonPaidDeltaAsMoney(0, 'money', 10)).toBeNull();
    expect(lessonPaidDeltaAsMoney(15, 'money', null)).toBeNull();
    expect(lessonPaidDeltaAsMoney(2, 'lessons', 30)).toBeNull();
  });
});

describe('replenishTaxJournalNote', () => {
  it('marks a positive top-up as included in taxes', () => {
    expect(
      replenishTaxJournalNote({
        excludeFromTaxes: false,
        prepaidDelta: 200,
        balanceKind: 'money',
        rate: null,
        currency: 'EUR',
        receivedOn: '2026-04-02',
      }),
    ).toEqual({
      included: true,
      failure: null,
      summary: 'Учтено в налогах · 200 EUR · 02.04.2026',
      amount: 200,
      currency: 'EUR',
      receivedOn: '2026-04-02',
    });
  });

  it('converts an included lesson top-up into money', () => {
    expect(
      replenishTaxJournalNote({
        excludeFromTaxes: false,
        prepaidDelta: 3,
        balanceKind: 'lessons',
        rate: 25.555,
        currency: 'BYN',
      }),
    ).toEqual({
      included: true,
      failure: null,
      summary: 'Учтено в налогах · 76.66 BYN',
      amount: 76.66,
      currency: 'BYN',
      receivedOn: null,
    });
  });

  it('keeps an excluded top-up out of taxes without a failure', () => {
    expect(
      replenishTaxJournalNote({
        excludeFromTaxes: true,
        prepaidDelta: 50,
        balanceKind: 'money',
        rate: 10,
        currency: 'EUR',
        receivedOn: '2026-04-02',
      }),
    ).toEqual({
      included: false,
      failure: null,
      summary: 'Пополнение не учитывается в налогах · 50 EUR · 02.04.2026',
      amount: 50,
      currency: 'EUR',
      receivedOn: '2026-04-02',
    });
  });

  it('describes an excluded lesson top-up in lessons when there is no rate', () => {
    expect(
      replenishTaxJournalNote({
        excludeFromTaxes: true,
        prepaidDelta: 4,
        balanceKind: 'lessons',
        rate: null,
        currency: 'BYN',
      }),
    ).toEqual({
      included: false,
      failure: null,
      summary: 'Пополнение не учитывается в налогах · 4 ур.',
      amount: 4,
      currency: 'BYN',
      receivedOn: null,
    });
  });

  it('reports a failure when prepaid is not positive', () => {
    expect(
      replenishTaxJournalNote({
        excludeFromTaxes: false,
        prepaidDelta: 0,
        balanceKind: 'money',
        rate: 10,
        currency: 'EUR',
        receivedOn: '2026-04-02',
      }),
    ).toEqual({
      included: false,
      failure: 'Пополнение сохранено в оплатах, но не попало в налоговый журнал',
      summary: 'Пополнение не попало в налоги · 0 EUR · 02.04.2026',
      amount: 0,
      currency: 'EUR',
      receivedOn: '2026-04-02',
    });

    expect(
      replenishTaxJournalNote({
        excludeFromTaxes: false,
        prepaidDelta: -5,
        balanceKind: 'money',
        rate: null,
        currency: 'USD',
      }),
    ).toEqual({
      included: false,
      failure: 'Пополнение сохранено в оплатах, но не попало в налоговый журнал',
      summary: 'Пополнение не попало в налоги · -5 USD',
      amount: -5,
      currency: 'USD',
      receivedOn: null,
    });
  });
});

describe('monthBoundsDates', () => {
  it('starts January on the first and ends at February', () => {
    expect(monthBoundsDates('2026-01')).toEqual({
      from: '2026-01-01',
      to: '2026-02-01',
    });
  });

  it('rolls December into the next year', () => {
    expect(monthBoundsDates('2026-12')).toEqual({
      from: '2026-12-01',
      to: '2027-01-01',
    });
  });
});

describe('occurredDateKey', () => {
  it('formats the calendar date in the given timezone', () => {
    expect(occurredDateKey('2026-01-15T22:30:00.000Z', 'Europe/Minsk')).toBe('2026-01-16');
    expect(occurredDateKey('2026-01-15T00:30:00.000Z', 'America/New_York')).toBe('2026-01-14');
    expect(occurredDateKey('2026-01-01T00:30:00.000Z', 'America/New_York')).toBe('2025-12-31');
    expect(occurredDateKey('2026-06-01T00:00:00.000Z', 'UTC')).toBe('2026-06-01');
  });
});

describe('movementReceivedDate', () => {
  it('keeps the YYYY-MM-DD prefix of a string', () => {
    expect(
      movementReceivedDate('2026-04-02', '2026-01-15T22:30:00.000Z', 'Europe/Minsk'),
    ).toBe('2026-04-02');
    expect(
      movementReceivedDate(
        '2026-04-02T10:00:00+03:00',
        '2026-01-15T22:30:00.000Z',
        'America/New_York',
      ),
    ).toBe('2026-04-02');
  });

  it('falls back to the occurred date in the timezone when receipt is missing or too short', () => {
    const occurredAt = '2026-01-15T22:30:00.000Z';
    expect(movementReceivedDate(null, occurredAt, 'Europe/Minsk')).toBe('2026-01-16');
    expect(movementReceivedDate('', occurredAt, 'Europe/Minsk')).toBe('2026-01-16');
    expect(movementReceivedDate('2026-04', occurredAt, 'Europe/Minsk')).toBe('2026-01-16');
  });
});
