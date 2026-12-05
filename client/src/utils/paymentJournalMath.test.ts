import { describe, expect, it } from 'vitest';
import type { BalanceKind, BalanceMovement } from '../api/types';
import type { ViewStudent } from './schedule';
import { fmtBalanceAmount, fmtBalanceNet } from './format';
import {
  attachRunningBalance,
  dateKeyInTimezone,
  defaultCustomPeriod,
  enrichMovements,
  groupJournalMovements,
  mainTimelineMovements,
  movementDeltaAsMoney,
  movementUnitKind,
  movementWhenLabel,
  movementsHaveMixedUnits,
  netBalance,
  periodRange,
  replenishLessonsDelta,
} from './paymentJournal';

const TZ_MOSCOW = 'Europe/Moscow';
const NOW = new Date('2026-03-15T22:30:00.000Z');

function student(partial: Partial<ViewStudent> & Pick<ViewStudent, 'id' | 'name'>): ViewStudent {
  return {
    initials: partial.name.slice(0, 1),
    hue: 200,
    tz: TZ_MOSCOW,
    rate: 10,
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
    occurredAt: '2026-03-15T12:00:00.000Z',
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

function contains(range: { from: string; to: string }, isoWithOffset: string): boolean {
  const t = new Date(isoWithOffset).getTime();
  return t >= new Date(range.from).getTime() && t < new Date(range.to).getTime();
}

describe('periodRange', () => {
  it('keeps every window ordered, including the morning the local date is already ahead of UTC', () => {
    const aprilMorning = new Date('2026-04-01T01:00:00+03:00');
    for (const period of ['week', 'month', 'quarter', 'all'] as const) {
      const range = periodRange(period, TZ_MOSCOW, undefined, aprilMorning);
      expect(new Date(range.from).getTime()).toBeLessThan(new Date(range.to).getTime());
      expect(contains(range, aprilMorning.toISOString())).toBe(true);
    }
  });

  it('covers the tutor month and leaves out the previous and next local day', () => {
    const march = periodRange('month', TZ_MOSCOW, undefined, new Date('2026-03-16T01:30:00+03:00'));
    expect(march.label).toBe('Март 2026 г.');
    expect(contains(march, '2026-03-01T00:30:00+03:00')).toBe(true);
    expect(contains(march, '2026-03-31T23:30:00+03:00')).toBe(true);
    expect(contains(march, '2026-02-28T23:30:00+03:00')).toBe(false);
    expect(contains(march, '2026-04-01T00:30:00+03:00')).toBe(false);
  });

  it('covers seven local days ending today', () => {
    const range = periodRange('week', TZ_MOSCOW, undefined, new Date('2026-03-16T01:30:00+03:00'));
    expect(range.label).toBe('7 дней');
    expect(contains(range, '2026-03-10T00:30:00+03:00')).toBe(true);
    expect(contains(range, '2026-03-16T23:30:00+03:00')).toBe(true);
    expect(contains(range, '2026-03-09T23:30:00+03:00')).toBe(false);
    expect(contains(range, '2026-03-17T00:30:00+03:00')).toBe(false);

    const honolulu = periodRange('week', 'Pacific/Honolulu', undefined, NOW);
    expect(contains(honolulu, '2026-03-15T12:00:00-10:00')).toBe(true);
    expect(contains(honolulu, '2026-03-08T12:00:00-10:00')).toBe(false);
  });

  it('covers three local months through the end of the current one', () => {
    const range = periodRange('quarter', 'UTC', undefined, new Date('2026-03-15T12:00:00Z'));
    expect(range.label).toBe('3 месяца');
    expect(contains(range, '2026-01-01T00:30:00Z')).toBe(true);
    expect(contains(range, '2026-03-31T23:30:00Z')).toBe(true);
    expect(contains(range, '2025-12-31T23:30:00Z')).toBe(false);
    expect(contains(range, '2026-04-01T00:30:00Z')).toBe(false);
  });

  it('covers one custom local day and swaps an inverted pair', () => {
    const day = periodRange('custom', TZ_MOSCOW, { from: '2026-02-10', to: '2026-02-10' }, NOW);
    expect(day.label).toBe('10/02/2026');
    expect(contains(day, '2026-02-10T00:30:00+03:00')).toBe(true);
    expect(contains(day, '2026-02-10T23:30:00+03:00')).toBe(true);
    expect(contains(day, '2026-02-09T23:30:00+03:00')).toBe(false);
    expect(contains(day, '2026-02-11T00:30:00+03:00')).toBe(false);

    const swapped = periodRange(
      'custom',
      TZ_MOSCOW,
      { from: '2026-04-10', to: '2026-04-02' },
      NOW,
    );
    expect(contains(swapped, '2026-04-02T12:00:00+03:00')).toBe(true);
    expect(contains(swapped, '2026-04-10T12:00:00+03:00')).toBe(true);
    expect(contains(swapped, '2026-04-01T12:00:00+03:00')).toBe(false);
    expect(swapped.label).toBe('02/04/2026 – 10/04/2026');
    expect(
      periodRange('custom', TZ_MOSCOW, { from: '2026-04-10', to: '2026-04-02' }, NOW, 'sunday')
        .label,
    ).toBe('04/02/2026 – 04/10/2026');
  });

  it('fills a missing custom bound with the timezone month through today', () => {
    const filled = periodRange('custom', TZ_MOSCOW, undefined, NOW);
    const explicit = periodRange(
      'custom',
      TZ_MOSCOW,
      { from: '2026-03-01', to: '2026-03-16' },
      NOW,
    );
    expect(filled).toEqual(explicit);
    expect(periodRange('custom', TZ_MOSCOW, { from: '2020-01-01', to: '' }, NOW)).toEqual(explicit);
    expect(contains(filled, '2026-03-01T00:30:00+03:00')).toBe(true);
    expect(contains(filled, '2026-03-16T23:30:00+03:00')).toBe(true);
    expect(contains(filled, '2026-02-28T23:30:00+03:00')).toBe(false);
  });
});

describe('movementWhenLabel', () => {
  it('shows the selected receipt day instead of the click time', () => {
    expect(
      movementWhenLabel(
        {
          occurredAt: '2026-03-25T11:00:00.000Z',
          receivedOn: '2026-02-10',
        },
        TZ_MOSCOW,
      ),
    ).toBe('10 февр. 2026 г.');
    expect(
      movementWhenLabel(
        { occurredAt: '2026-03-15T12:00:00.000Z', receivedOn: null },
        TZ_MOSCOW,
      ),
    ).toBe('вс, 15 мар., 15:00');
  });
});

describe('dateKeyInTimezone', () => {
  it('returns the calendar date in the given timezone', () => {
    expect(dateKeyInTimezone(TZ_MOSCOW, NOW)).toBe('2026-03-16');
    expect(dateKeyInTimezone('Pacific/Honolulu', NOW)).toBe('2026-03-15');
    expect(dateKeyInTimezone('UTC', new Date('2026-03-15T23:59:00.000Z'))).toBe('2026-03-15');
    expect(dateKeyInTimezone('UTC', new Date('2026-03-16T00:00:00.000Z'))).toBe('2026-03-16');
  });
});

describe('defaultCustomPeriod', () => {
  it('starts on the first of the timezone month and ends on the timezone today', () => {
    expect(defaultCustomPeriod(TZ_MOSCOW, NOW)).toEqual({
      from: '2026-03-01',
      to: '2026-03-16',
    });
    expect(defaultCustomPeriod('Pacific/Honolulu', NOW)).toEqual({
      from: '2026-03-01',
      to: '2026-03-15',
    });
    expect(defaultCustomPeriod(TZ_MOSCOW, new Date('2026-03-31T22:00:00.000Z'))).toEqual({
      from: '2026-04-01',
      to: '2026-04-01',
    });
  });
});

describe('netBalance', () => {
  it('subtracts debt from prepaid', () => {
    expect(netBalance(100, 40)).toBe(60);
    expect(netBalance(0, 5)).toBe(-5);
    expect(netBalance(7, 7)).toBe(0);
    expect(netBalance(10.25, 0.25)).toBe(10);
  });
});

describe('movementUnitKind', () => {
  const moneyStudent = student({ id: 'payer', name: 'Павел', balanceKind: 'money' });
  const lessonsStudent = student({ id: 'payer', name: 'Павел', balanceKind: 'lessons' });

  it('prefers the movement kind, then the student, then money', () => {
    expect(
      movementUnitKind(movement({ id: 'm', kind: 'manual', balanceKind: 'lessons' }), moneyStudent),
    ).toBe('lessons');
    expect(
      movementUnitKind(
        movement({ id: 'm', kind: 'manual', balanceKind: undefined as unknown as BalanceKind }),
        lessonsStudent,
      ),
    ).toBe('lessons');
    expect(
      movementUnitKind(
        movement({ id: 'm', kind: 'manual', balanceKind: undefined as unknown as BalanceKind }),
        undefined,
      ),
    ).toBe('money');
  });
});

describe('movementsHaveMixedUnits', () => {
  const payer = student({ id: 'payer', name: 'Павел', balanceKind: 'money' });

  it('is true only when stored units differ', () => {
    const money = movement({ id: 'a', kind: 'replenish', balanceKind: 'money' });
    const lessons = movement({ id: 'b', kind: 'replenish', balanceKind: 'lessons' });
    const unset = movement({
      id: 'c',
      kind: 'manual',
      balanceKind: undefined as unknown as BalanceKind,
    });

    expect(movementsHaveMixedUnits([], payer)).toBe(false);
    expect(movementsHaveMixedUnits([money, money], payer)).toBe(false);
    expect(movementsHaveMixedUnits([money, lessons], payer)).toBe(true);
    expect(movementsHaveMixedUnits([unset, unset], payer)).toBe(false);
    expect(movementsHaveMixedUnits([unset, lessons], payer)).toBe(true);
  });
});

describe('replenishLessonsDelta', () => {
  const withRate = student({ id: 'payer', name: 'Павел', balanceKind: 'money', rate: 10 });
  const noRate = student({ id: 'payer', name: 'Павел', balanceKind: 'money', rate: null });

  it('converts a money replenish with the student rate and leaves lesson units unchanged', () => {
    expect(
      replenishLessonsDelta(
        movement({ id: 'r', kind: 'replenish', balanceKind: 'money', prepaidDelta: 15 }),
        withRate,
      ),
    ).toBe(2);
    expect(
      replenishLessonsDelta(
        movement({ id: 'r', kind: 'replenish', balanceKind: 'money', prepaidDelta: 250 }),
        student({ id: 'payer', name: 'Павел', rate: 100 }),
      ),
    ).toBe(3);
    expect(
      replenishLessonsDelta(
        movement({ id: 'r', kind: 'replenish', balanceKind: 'money', prepaidDelta: 40 }),
        student({ id: 'payer', name: 'Павел', rate: 10 }),
      ),
    ).toBe(4);
    expect(
      replenishLessonsDelta(
        movement({ id: 'r', kind: 'replenish', balanceKind: 'lessons', prepaidDelta: 15 }),
        withRate,
      ),
    ).toBe(15);
  });

  it('returns null for a missing rate and for non-replenish kinds', () => {
    const moneyReplenish = movement({
      id: 'r',
      kind: 'replenish',
      balanceKind: 'money',
      prepaidDelta: 15,
    });
    expect(replenishLessonsDelta(moneyReplenish, noRate)).toBeNull();
    expect(replenishLessonsDelta(moneyReplenish, student({ id: 'payer', name: 'Павел', rate: 0 }))).toBeNull();
    expect(replenishLessonsDelta(moneyReplenish, student({ id: 'payer', name: 'Павел', rate: -5 }))).toBeNull();
    expect(replenishLessonsDelta(moneyReplenish, undefined)).toBeNull();
    expect(
      replenishLessonsDelta(
        movement({ id: 'r', kind: 'replenish', balanceKind: 'lessons', prepaidDelta: 15 }),
        undefined,
      ),
    ).toBe(15);
    expect(
      replenishLessonsDelta(
        movement({ id: 'm', kind: 'manual', balanceKind: 'lessons', prepaidDelta: 15 }),
        withRate,
      ),
    ).toBeNull();
    expect(
      replenishLessonsDelta(
        movement({ id: 'c', kind: 'lesson_charge', balanceKind: 'money', prepaidDelta: -15 }),
        withRate,
      ),
    ).toBeNull();
  });
});

describe('movementDeltaAsMoney', () => {
  it('multiplies lesson amounts by rate and passes money amounts through', () => {
    const lessons = movement({ id: 'm', kind: 'manual', balanceKind: 'lessons', prepaidDelta: 100 });
    const money = movement({ id: 'm', kind: 'manual', balanceKind: 'money', prepaidDelta: 100 });
    const lessonsStudent = student({ id: 'payer', name: 'Павел', balanceKind: 'lessons', rate: 10 });

    expect(movementDeltaAsMoney(15, lessons, lessonsStudent)).toBe(150);
    expect(movementDeltaAsMoney(1.5, lessons, lessonsStudent)).toBe(15);
    expect(movementDeltaAsMoney(7, lessons, student({ id: 'payer', name: 'Павел', rate: 3 }))).toBe(21);
    expect(movementDeltaAsMoney(15, money, student({ id: 'payer', name: 'Павел', rate: null }))).toBe(15);
    expect(movementDeltaAsMoney(15, lessons, student({ id: 'payer', name: 'Павел', rate: null }))).toBeNull();
    expect(movementDeltaAsMoney(15, lessons, undefined)).toBeNull();
    expect(movementDeltaAsMoney(2, lessons, student({ id: 'payer', name: 'Павел', rate: 0 }))).toBeNull();
    expect(
      movementDeltaAsMoney(
        4,
        movement({ id: 'm', kind: 'manual', balanceKind: undefined as unknown as BalanceKind }),
        lessonsStudent,
      ),
    ).toBe(40);
    expect(
      movementDeltaAsMoney(
        4,
        movement({ id: 'm', kind: 'manual', balanceKind: undefined as unknown as BalanceKind }),
        undefined,
      ),
    ).toBe(4);
  });
});

describe('mainTimelineMovements', () => {
  it('keeps root movements in input order and drops settle children', () => {
    const child = movement({ id: 'child', kind: 'lesson_paid', parentMovementId: 'p1' });
    const p1 = movement({ id: 'p1', kind: 'replenish' });
    const child2 = movement({ id: 'child-2', kind: 'lesson_paid', parentMovementId: 'p2' });
    const p2 = movement({ id: 'p2', kind: 'lesson_charge' });

    expect(mainTimelineMovements([child, p1, child2, p2]).map((m) => m.id)).toEqual(['p1', 'p2']);
    expect(mainTimelineMovements([])).toEqual([]);
  });
});

describe('enrichMovements', () => {
  const payer = student({ id: 'payer', name: 'Павел', balanceKind: 'money', currency: 'EUR', rate: 10 });
  const ada = student({ id: 'ada', name: 'Ада', balanceKind: 'lessons', currency: 'EUR' });
  const students = new Map<string, ViewStudent>([
    ['payer', payer],
    ['ada', ada],
  ]);

  it('labels the signed delta and the after-snapshot net in each row unit', () => {
    const rows = enrichMovements(
      [
        movement({
          id: 'credit',
          kind: 'replenish',
          prepaidDelta: 80,
          debtDelta: 30,
          prepaidAfter: 120,
          debtAfter: 20,
          balanceKind: 'money',
        }),
        movement({
          id: 'lessons',
          kind: 'lesson_charge',
          studentId: 'ada',
          prepaidDelta: 0,
          debtDelta: 2,
          prepaidAfter: 1,
          debtAfter: 3,
          balanceKind: 'lessons',
        }),
        movement({
          id: 'flat',
          kind: 'manual',
          prepaidDelta: 0,
          debtDelta: 0,
          prepaidAfter: 0,
          debtAfter: 0,
        }),
      ],
      students,
      TZ_MOSCOW,
    );

    expect(rows.map((r) => r.id)).toEqual(['credit', 'lessons', 'flat']);
    expect(rows[0]).toMatchObject({
      balanceKind: 'money',
      currency: 'EUR',
      studentName: 'Павел',
      amountLabel: '+' + fmtBalanceAmount(50, 'money', 'EUR'),
      netLabel: fmtBalanceNet(120, 20, 'money', 'EUR'),
      tone: 'credit',
      whenLabel: 'вс, 15 мар., 15:00',
    });
    expect(rows[0]!.netLabel).toBe(fmtBalanceNet(100, 0, 'money', 'EUR'));
    expect(rows[1]).toMatchObject({
      balanceKind: 'lessons',
      studentName: 'Ада',
      amountLabel: '−' + fmtBalanceAmount(2, 'lessons', 'EUR'),
      netLabel: fmtBalanceNet(1, 3, 'lessons', 'EUR'),
      tone: 'debt',
    });
    expect(rows[1]!.netLabel).toBe('−' + fmtBalanceAmount(2, 'lessons', 'EUR'));
    expect(rows[2]!.amountLabel).toBe('—');
    expect(rows[2]!.netLabel).toBe('0');
  });

  it('marks a positive lesson_paid debt delta as a payment reversal for the charged student', () => {
    const [row] = enrichMovements(
      [
        movement({
          id: 'undo',
          kind: 'lesson_paid',
          chargedForStudentId: 'ada',
          prepaidDelta: 0,
          debtDelta: 10,
          prepaidAfter: 0,
          debtAfter: 10,
          studentId: 'missing',
        }),
      ],
      students,
      'America/New_York',
    );

    expect(row).toMatchObject({
      studentName: 'Ученик',
      currency: 'EUR',
      chargedForName: 'Ада',
      title: 'Отмена оплаты · Ада',
      tone: 'neutral',
      amountLabel: '−' + fmtBalanceAmount(10, 'money', 'EUR'),
      netLabel: fmtBalanceNet(0, 10, 'money', 'EUR'),
      whenLabel: 'вс, 15 мар., 08:00',
    });
  });
});

describe('groupJournalMovements', () => {
  const payer = student({ id: 'payer', name: 'Павел', balanceKind: 'money', currency: 'EUR' });
  const kid = student({ id: 'kid', name: 'Аня', balanceKind: 'lessons', currency: 'EUR' });
  const students = new Map<string, ViewStudent>([
    ['payer', payer],
    ['kid', kid],
  ]);

  it('sorts allocations by time and adds the unallocated money remainder', () => {
    const parent = movement({
      id: 'rep',
      kind: 'replenish',
      prepaidDelta: 10,
      prepaidAfter: 3,
      debtAfter: 0,
    });
    const later = movement({
      id: 'later',
      kind: 'lesson_paid',
      parentMovementId: 'rep',
      occurredAt: '2026-03-02T12:00:00.000Z',
      prepaidDelta: -4,
      debtDelta: -4,
    });
    const earlier = movement({
      id: 'earlier',
      kind: 'lesson_paid',
      parentMovementId: 'rep',
      occurredAt: '2026-03-01T12:00:00.000Z',
      prepaidDelta: -100,
      debtDelta: -3,
    });
    const [row] = groupJournalMovements(
      enrichMovements([parent], students, TZ_MOSCOW),
      [later, parent, earlier],
      students,
    );

    expect(row!.title).toBe('Пополнение — Списание');
    expect(row!.isCompoundReplenish).toBe(true);
    expect(row!.tone).toBe('credit');
    expect(row!.allocations!.map((a) => a.id)).toEqual(['earlier', 'later', 'rep:remainder']);
    expect(row!.allocations!.map((a) => a.amountLabel)).toEqual([
      fmtBalanceAmount(3, 'money', 'EUR'),
      fmtBalanceAmount(4, 'money', 'EUR'),
      fmtBalanceAmount(3, 'money', 'EUR'),
    ]);
    expect(row!.allocations![2]).toMatchObject({
      title: 'Остаток на балансе',
      chargedForName: null,
    });
  });

  it('subtracts mixed lesson units from the money replenish without converting', () => {
    const parent = movement({
      id: 'rep',
      kind: 'replenish',
      prepaidDelta: 100,
      prepaidAfter: 98,
    });
    const child = movement({
      id: 'child',
      kind: 'lesson_paid',
      studentId: 'kid',
      parentMovementId: 'rep',
      balanceKind: 'lessons',
      debtDelta: -2,
      prepaidDelta: -2,
      occurredAt: '2026-03-01T12:00:00.000Z',
    });
    const [row] = groupJournalMovements(
      enrichMovements([parent], students, TZ_MOSCOW),
      [parent, child],
      students,
    );

    expect(movementsHaveMixedUnits([parent, child], payer)).toBe(true);
    expect(row!.allocations!.map((a) => a.amountLabel)).toEqual([
      fmtBalanceAmount(2, 'lessons', 'EUR'),
      fmtBalanceAmount(98, 'money', 'EUR'),
    ]);
  });

  it('omits a remainder when the children cover the replenish or exceed it', () => {
    const exact = movement({ id: 'exact', kind: 'replenish', prepaidDelta: 6, prepaidAfter: 0 });
    const exactChild = movement({
      id: 'paid',
      kind: 'lesson_paid',
      parentMovementId: 'exact',
      debtDelta: -6,
    });
    const over = movement({ id: 'over', kind: 'replenish', prepaidDelta: 5, prepaidAfter: 0 });
    const overChild = movement({
      id: 'paid-over',
      kind: 'lesson_paid',
      parentMovementId: 'over',
      debtDelta: -6,
    });
    const charge = movement({
      id: 'charge',
      kind: 'lesson_charge',
      prepaidDelta: -8,
      debtDelta: 0,
      prepaidAfter: 2,
      debtAfter: 0,
    });
    const nested = movement({
      id: 'nested',
      kind: 'lesson_paid',
      parentMovementId: 'charge',
      prepaidDelta: 0,
      debtDelta: -1,
    });

    const rows = groupJournalMovements(
      enrichMovements([exact, over, charge], students, TZ_MOSCOW),
      [exact, exactChild, over, overChild, charge, nested],
      students,
    );

    expect(rows[0]!.allocations).toHaveLength(1);
    expect(rows[0]!.allocations![0]!.amountLabel).toBe(fmtBalanceAmount(6, 'money', 'EUR'));
    expect(rows[1]!.allocations).toHaveLength(1);
    expect(rows[1]!.allocations![0]!.amountLabel).toBe(fmtBalanceAmount(6, 'money', 'EUR'));
    expect(rows[2]).toMatchObject({
      title: 'Списание за урок',
      tone: 'debt',
      isCompoundReplenish: false,
    });
    expect(rows[2]!.allocations).toEqual([
      {
        id: 'nested',
        title: 'Оплата урока',
        amountLabel: fmtBalanceAmount(1, 'money', 'EUR'),
        chargedForName: null,
      },
    ]);
  });

  it('returns a row unchanged when it has no children', () => {
    const [row] = enrichMovements(
      [movement({ id: 'solo', kind: 'manual', prepaidDelta: 4, prepaidAfter: 4 })],
      students,
      TZ_MOSCOW,
    );
    expect(groupJournalMovements([row!], [], students)[0]).toBe(row);
  });
});

describe('attachRunningBalance', () => {
  it('keeps snapshot nets in the given row order', () => {
    const payer = student({ id: 'payer', name: 'Павел', balanceKind: 'money' });
    const students = new Map<string, ViewStudent>([['payer', payer]]);
    const rows = enrichMovements(
      [
        movement({
          id: 'newest',
          kind: 'replenish',
          occurredAt: '2026-03-15T12:00:00.000Z',
          prepaidDelta: 25,
          prepaidAfter: 30,
          debtAfter: 5,
          balanceKind: 'money',
        }),
        movement({
          id: 'mid',
          kind: 'manual',
          occurredAt: '2026-03-10T12:00:00.000Z',
          prepaidDelta: 8,
          prepaidAfter: 8,
          debtAfter: 0,
          balanceKind: 'lessons',
        }),
        movement({
          id: 'oldest',
          kind: 'lesson_charge',
          occurredAt: '2026-03-01T12:00:00.000Z',
          prepaidDelta: 0,
          debtDelta: 2,
          prepaidAfter: 0,
          debtAfter: 2,
          balanceKind: 'money',
        }),
      ],
      students,
      TZ_MOSCOW,
    );

    const withRunning = attachRunningBalance(rows);

    expect(withRunning.map((r) => r.id)).toEqual(['newest', 'mid', 'oldest']);
    expect(withRunning.map((r) => r.runningNet)).toEqual([
      fmtBalanceNet(30, 5, 'money', 'EUR'),
      fmtBalanceNet(8, 0, 'lessons', 'EUR'),
      fmtBalanceNet(0, 2, 'money', 'EUR'),
    ]);
    expect(withRunning.map((r) => r.runningNet)).toEqual(rows.map((r) => r.netLabel));
    expect(withRunning[0]!.runningNet).toBe('+' + fmtBalanceAmount(25, 'money', 'EUR'));
    expect(withRunning[1]!.runningNet).toBe('+' + fmtBalanceAmount(8, 'lessons', 'EUR'));
    expect(withRunning[2]!.runningNet).toBe('−' + fmtBalanceAmount(2, 'money', 'EUR'));
  });
});
