import { describe, expect, it } from 'vitest';
import type { BalanceMovement } from '../api/types';
import { fmtBalanceAmount, fmtBalanceNet, fmtLessonWhen } from './format';
import type { ViewStudent } from './schedule';
import { buildJournalRows, periodSummary } from './paymentJournal';

function student(partial: Partial<ViewStudent> & Pick<ViewStudent, 'id' | 'name'>): ViewStudent {
  return {
    initials: partial.name.slice(0, 1),
    hue: 200,
    tz: 'Europe/Moscow',
    rate: 1333,
    currency: 'EUR',
    meet: null,
    note: null,
    group: false,
    members: [],
    balanceKind: 'money',
    prepaid: 0,
    debt: 0,
    excludeFromTaxes: false,
    billingStudentId: null,
    openLessonDebt: 0,
    telegramLinked: false,
    telegramUsername: null,
    vacation: null,
    ...partial,
  };
}

function movement(
  partial: Partial<BalanceMovement> & Pick<BalanceMovement, 'id' | 'kind'>,
): BalanceMovement {
  return {
    studentId: 'payer',
    chargedForStudentId: null,
    lessonId: null,
    occurredAt: '2026-03-01T12:00:00.000Z',
    prepaidDelta: 0,
    debtDelta: 0,
    prepaidAfter: 0,
    debtAfter: 0,
    balanceKind: 'money',
    parentMovementId: null,
    receivedOn: null,
    ...partial,
  };
}

describe('buildJournalRows', () => {
  const students = new Map<string, ViewStudent>([
    ['payer', student({ id: 'payer', name: 'C' })],
    ['a', student({ id: 'a', name: 'A', billingStudentId: 'payer' })],
    ['b', student({ id: 'b', name: 'B', billingStudentId: 'payer' })],
  ]);

  it('groups replenish children into Пополнение — Списание with allocations', () => {
    const replenishId = 'rep-1';
    const movements: BalanceMovement[] = [
      movement({
        id: replenishId,
        kind: 'replenish',
        prepaidDelta: 4000,
        prepaidAfter: 4000,
        occurredAt: '2026-03-01T12:00:00.000Z',
      }),
      movement({
        id: 'paid-1',
        kind: 'lesson_paid',
        parentMovementId: replenishId,
        chargedForStudentId: null,
        prepaidDelta: -1333,
        debtDelta: -1333,
        prepaidAfter: 2667,
        debtAfter: 2667,
        lessonId: 'l1',
        occurredAt: '2026-03-01T12:00:01.000Z',
      }),
      movement({
        id: 'paid-2',
        kind: 'lesson_paid',
        parentMovementId: replenishId,
        chargedForStudentId: 'a',
        prepaidDelta: -1333,
        debtDelta: -1333,
        prepaidAfter: 1334,
        debtAfter: 1334,
        lessonId: 'l2',
        occurredAt: '2026-03-01T12:00:02.000Z',
      }),
      movement({
        id: 'paid-3',
        kind: 'lesson_paid',
        parentMovementId: replenishId,
        chargedForStudentId: 'b',
        prepaidDelta: -1333,
        debtDelta: -1333,
        prepaidAfter: 1,
        debtAfter: 1,
        lessonId: 'l3',
        occurredAt: '2026-03-01T12:00:03.000Z',
      }),
    ];

    const rows = buildJournalRows(movements, students, 'Europe/Moscow');

    expect(rows).toHaveLength(1);
    expect(rows[0]!.id).toBe(replenishId);
    expect(rows[0]!.title).toBe('Пополнение — Списание');
    expect(rows[0]!.isCompoundReplenish).toBe(true);
    expect(rows[0]!.allocations).toHaveLength(4);
    expect(rows[0]!.allocations!.map((a) => a.title)).toEqual([
      'Оплата урока',
      'Оплата урока · A',
      'Оплата урока · B',
      'Остаток на балансе',
    ]);
    const lessonAmt = fmtBalanceAmount(1333, 'money', 'EUR');
    expect(rows[0]!.allocations!.map((a) => a.amountLabel)).toEqual([
      lessonAmt,
      lessonAmt,
      lessonAmt,
      fmtBalanceAmount(1, 'money', 'EUR'),
    ]);
    expect(rows.map((r) => r.id)).not.toContain('paid-1');
  });

  it('keeps plain replenish title when there are no children', () => {
    const movements: BalanceMovement[] = [
      movement({
        id: 'rep-clean',
        kind: 'replenish',
        prepaidDelta: 2000,
        prepaidAfter: 2000,
      }),
    ];

    const rows = buildJournalRows(movements, students, 'Europe/Moscow');

    expect(rows).toHaveLength(1);
    expect(rows[0]!.title).toBe('Пополнение');
    expect(rows[0]!.isCompoundReplenish).toBeFalsy();
    expect(rows[0]!.allocations).toBeUndefined();
  });

  it('nests forgiven and paid lessons under a correction and keeps the final balance', () => {
    const correctionId = 'corr-1';
    const movements: BalanceMovement[] = [
      movement({
        id: correctionId,
        kind: 'manual',
        prepaidDelta: 1500,
        debtDelta: -4500,
        prepaidAfter: 1500,
        debtAfter: 0,
        occurredAt: '2026-03-04T12:00:00.000Z',
      }),
      movement({
        id: 'paid-1',
        kind: 'lesson_paid',
        parentMovementId: correctionId,
        prepaidDelta: -4500,
        debtDelta: -4500,
        lessonId: 'l1',
        occurredAt: '2026-03-04T12:00:00.000Z',
        lessonStartUtc: '2026-03-01T07:00:00.000Z',
      }),
      movement({
        id: 'forgive-1',
        kind: 'lesson_forgive',
        parentMovementId: correctionId,
        prepaidDelta: 0,
        debtDelta: -40,
        lessonId: 'l2',
        occurredAt: '2026-03-02T10:00:00.000Z',
      }),
    ];

    const rows = buildJournalRows(movements, students, 'Europe/Moscow');
    expect(rows).toHaveLength(1);
    expect(rows[0]!.title).toBe('Корректировка');
    expect(rows[0]!.netLabel).toBe(fmtBalanceNet(1500, 0, 'money', 'EUR'));
    expect(rows[0]!.allocations?.map((row) => row.title)).toEqual([
      `Оплата урока · ${fmtLessonWhen('2026-03-01T07:00:00.000Z', 'Europe/Moscow')}`,
      `Долг аннулирован · ${fmtLessonWhen('2026-03-02T10:00:00.000Z', 'Europe/Moscow')}`,
      'Остаток на балансе',
    ]);
  });
});

describe('periodSummary', () => {
  const payer = student({ id: 'payer', name: 'C', currency: 'EUR', balanceKind: 'money' });

  it('separates payments received and lesson charges without cancelling them out', () => {
    const movements: BalanceMovement[] = [
      movement({ id: 'ch-1', kind: 'lesson_charge', prepaidDelta: -1333, debtDelta: 0 }),
      movement({ id: 'ch-2', kind: 'lesson_charge', prepaidDelta: 0, debtDelta: 1333 }),
      movement({ id: 'rep-1', kind: 'replenish', prepaidDelta: 2666, debtDelta: 0 }),
      movement({
        id: 'paid-child',
        kind: 'lesson_paid',
        parentMovementId: 'rep-1',
        prepaidDelta: -1333,
        debtDelta: -1333,
      }),
    ];

    const res = periodSummary(movements, payer);
    expect(res).toEqual({
      paid: '+' + fmtBalanceAmount(2666, 'money', 'EUR'),
      paidPositive: true,
      charged: fmtBalanceAmount(2666, 'money', 'EUR'),
    });
  });

  it('accounts for direct lesson_paid, payment reversals, lesson_reverse, and ignores manual', () => {
    const movements: BalanceMovement[] = [
      movement({ id: 'ch-1', kind: 'lesson_charge', prepaidDelta: 0, debtDelta: 1000 }),
      movement({ id: 'ch-2', kind: 'lesson_charge', prepaidDelta: 0, debtDelta: 1000 }),
      movement({ id: 'paid-1', kind: 'lesson_paid', prepaidDelta: 0, debtDelta: -1000 }),
      movement({ id: 'unpaid-1', kind: 'lesson_paid', prepaidDelta: 0, debtDelta: 1000 }),
      movement({ id: 'rev-2', kind: 'lesson_reverse', prepaidDelta: 0, debtDelta: -1000 }),
      movement({ id: 'man-1', kind: 'manual', prepaidDelta: 500, debtDelta: 0 }),
    ];

    const res = periodSummary(movements, payer);
    expect(res).toEqual({
      paid: fmtBalanceAmount(0, 'money', 'EUR'),
      paidPositive: false,
      charged: fmtBalanceAmount(1000, 'money', 'EUR'),
    });
  });
});
