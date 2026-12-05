import { describe, expect, it } from 'vitest';
import type { BalanceMovement, Lesson } from '../api/types';
import {
  computeFinanceByCurrency,
  computeKpis,
  computeReplenishmentIncomeTimeline,
  computeStatusBreakdown,
  computeTimeline,
  computeWeekdayDistribution,
  fmtPct,
  portfolioSummary,
  shouldBucketByWeek,
  totalReplenishmentLessons,
} from './analytics';
import { stubStudent } from './testFixtures';

const TZ = 'Europe/Moscow';

function lesson(partial: Partial<Lesson> & Pick<Lesson, 'id'>): Lesson {
  return {
    tutorId: 'tutor-1',
    studentId: 'student-1',
    startUtc: '2026-03-02T10:00:00.000Z',
    durationMin: 60,
    academicUnits: 1,
    status: 'completed',
    type: 'solo',
    paid: false,
    notes: null,
    balanceCharged: false,
    chargeDebtDelta: 0,
    balancePaidApplied: false,
    recurringScheduleId: null,
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
    ...partial,
  };
}

function movement(
  partial: Partial<BalanceMovement> & Pick<BalanceMovement, 'id' | 'kind'>,
): BalanceMovement {
  return {
    studentId: 'student-1',
    chargedForStudentId: null,
    lessonId: null,
    occurredAt: '2026-03-02T10:00:00.000Z',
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

describe('computeKpis', () => {
  it('returns zeros and null rates for an empty lesson list', () => {
    const students = [stubStudent({ id: 'a' }), stubStudent({ id: 'b' })];
    const kpis = computeKpis([], students, null);
    expect(kpis).toEqual({
      totalLessons: 0,
      completedLessons: 0,
      cancelledLessons: 0,
      noShowLessons: 0,
      plannedLessons: 0,
      academicHours: 0,
      completionRate: null,
      cancellationRate: null,
      soloLessons: 0,
      groupLessons: 0,
      recurringShare: null,
      activeStudents: 2,
    });
  });

  it('counts the selected student as active even when there are no lessons', () => {
    expect(computeKpis([], [], 'student-1').activeStudents).toBe(1);
    expect(computeKpis([], [], null).activeStudents).toBe(0);
  });

  it('excludes cancelled lessons from academic hours and rates only finished lessons', () => {
    const lessons = [
      lesson({
        id: 'done',
        status: 'completed',
        type: 'solo',
        academicUnits: 2,
        recurringScheduleId: 'series-1',
        studentId: 's1',
      }),
      lesson({
        id: 'gone',
        status: 'cancelled',
        type: 'group',
        academicUnits: 1,
        studentId: 's1',
        startUtc: '2026-03-03T10:00:00.000Z',
      }),
      lesson({
        id: 'miss',
        status: 'no_show',
        type: 'solo',
        academicUnits: 1,
        studentId: 's2',
        startUtc: '2026-03-04T10:00:00.000Z',
      }),
      lesson({
        id: 'next',
        status: 'planned',
        type: 'group',
        academicUnits: 2,
        studentId: 's3',
        startUtc: '2026-03-05T10:00:00.000Z',
      }),
    ];

    const kpis = computeKpis(lessons, [stubStudent()], null);

    expect(kpis.totalLessons).toBe(4);
    expect(kpis.completedLessons).toBe(1);
    expect(kpis.cancelledLessons).toBe(1);
    expect(kpis.noShowLessons).toBe(1);
    expect(kpis.plannedLessons).toBe(1);
    expect(kpis.academicHours).toBe(5);
    expect(kpis.completionRate).toBeCloseTo(1 / 3);
    expect(kpis.cancellationRate).toBeCloseTo(2 / 3);
    expect(kpis.soloLessons).toBe(2);
    expect(kpis.groupLessons).toBe(2);
    expect(kpis.recurringShare).toBe(0.25);
    expect(kpis.activeStudents).toBe(3);
  });

  it('leaves both rates null when every lesson is still planned', () => {
    const kpis = computeKpis(
      [lesson({ id: 'p', status: 'planned', academicUnits: 2 })],
      [],
      'student-1',
    );
    expect(kpis.academicHours).toBe(2);
    expect(kpis.completionRate).toBeNull();
    expect(kpis.cancellationRate).toBeNull();
    expect(kpis.recurringShare).toBe(0);
    expect(kpis.activeStudents).toBe(1);
  });

  it('treats a fully cancelled set as a 0% completion and 100% cancellation', () => {
    const kpis = computeKpis(
      [lesson({ id: 'c', status: 'cancelled', academicUnits: 2 })],
      [],
      null,
    );
    expect(kpis.academicHours).toBe(0);
    expect(kpis.completionRate).toBe(0);
    expect(kpis.cancellationRate).toBe(1);
    expect(kpis.activeStudents).toBe(1);
  });
});

describe('computeTimeline', () => {
  it('returns no buckets when there are no lessons', () => {
    expect(computeTimeline([], TZ, false)).toEqual([]);
  });

  it('drops cancelled lessons and buckets the rest by Moscow calendar day', () => {
    const buckets = computeTimeline(
      [
        lesson({
          id: 'late',
          startUtc: '2026-03-02T21:30:00.000Z',
          academicUnits: 2,
          status: 'completed',
        }),
        lesson({
          id: 'day',
          startUtc: '2026-03-02T10:00:00.000Z',
          academicUnits: 1,
          status: 'planned',
        }),
        lesson({
          id: 'skip',
          startUtc: '2026-03-02T10:00:00.000Z',
          academicUnits: 2,
          status: 'cancelled',
        }),
      ],
      TZ,
      false,
    );

    expect(buckets).toEqual([
      { key: '2026-03-02', label: '2 мар', count: 1, hours: 1 },
      { key: '2026-03-03', label: '3 мар', count: 1, hours: 2 },
    ]);
  });

  it('rolls days into the Monday that starts the week', () => {
    const buckets = computeTimeline(
      [
        lesson({ id: 'mon', startUtc: '2026-03-02T10:00:00.000Z', academicUnits: 1 }),
        lesson({ id: 'sun-utc-mon-msk', startUtc: '2026-03-08T21:30:00.000Z', academicUnits: 2 }),
        lesson({ id: 'sun', startUtc: '2026-03-08T20:00:00.000Z', academicUnits: 1, status: 'no_show' }),
        lesson({ id: 'cancelled', startUtc: '2026-03-08T20:00:00.000Z', status: 'cancelled' }),
      ],
      TZ,
      true,
    );

    expect(buckets).toEqual([
      { key: '2026-03-02', label: '2 мар', count: 2, hours: 2 },
      { key: '2026-03-09', label: '9 мар', count: 1, hours: 2 },
    ]);
  });
});

describe('computeStatusBreakdown', () => {
  it('returns an empty list when there are no lessons', () => {
    expect(computeStatusBreakdown([])).toEqual([]);
  });

  it('keeps status order and reports each share of the total', () => {
    const slices = computeStatusBreakdown([
      lesson({ id: 'p', status: 'planned' }),
      lesson({ id: 'd', status: 'completed' }),
      lesson({ id: 'c', status: 'cancelled' }),
      lesson({ id: 'n', status: 'no_show' }),
      lesson({ id: 'd2', status: 'completed' }),
    ]);

    expect(slices.map((s) => s.status)).toEqual(['planned', 'completed', 'cancelled', 'no_show']);
    expect(slices.map((s) => [s.label, s.count, s.pct, s.tone])).toEqual([
      ['Запланировано', 1, 20, 'primary'],
      ['Проведено', 2, 40, 'credit'],
      ['Отменено', 1, 20, 'muted'],
      ['Неявка', 1, 20, 'debt'],
    ]);
  });
});

describe('computeWeekdayDistribution', () => {
  it('returns seven zero buckets for an empty list', () => {
    const buckets = computeWeekdayDistribution([], TZ);
    expect(buckets).toEqual([
      { day: 0, label: 'Пн', count: 0 },
      { day: 1, label: 'Вт', count: 0 },
      { day: 2, label: 'Ср', count: 0 },
      { day: 3, label: 'Чт', count: 0 },
      { day: 4, label: 'Пт', count: 0 },
      { day: 5, label: 'Сб', count: 0 },
      { day: 6, label: 'Вс', count: 0 },
    ]);
  });

  it('uses Europe/Moscow weekdays and ignores cancelled lessons', () => {
    const buckets = computeWeekdayDistribution(
      [
        lesson({ id: 'mon', startUtc: '2026-03-01T21:30:00.000Z', status: 'completed' }),
        lesson({ id: 'sun', startUtc: '2026-03-01T20:00:00.000Z', status: 'planned' }),
        lesson({ id: 'skip', startUtc: '2026-03-01T21:30:00.000Z', status: 'cancelled' }),
        lesson({ id: 'fri', startUtc: '2026-03-06T10:00:00.000Z', status: 'no_show' }),
      ],
      TZ,
    );

    expect(buckets.map((b) => b.count)).toEqual([1, 0, 0, 0, 1, 0, 1]);
    expect(buckets[0]).toEqual({ day: 0, label: 'Пн', count: 1 });
    expect(buckets[4]).toEqual({ day: 4, label: 'Пт', count: 1 });
    expect(buckets[6]).toEqual({ day: 6, label: 'Вс', count: 1 });
  });
});

describe('computeFinanceByCurrency', () => {
  const usd = stubStudent({
    id: 'usd',
    currency: 'USD',
    rate: 10,
    balanceKind: 'money',
    prepaid: 100,
    debt: 40,
  });
  const eur = stubStudent({
    id: 'eur',
    currency: 'EUR',
    rate: 15,
    balanceKind: 'lessons',
    prepaid: 4,
    debt: 1,
  });
  const gbp = stubStudent({
    id: 'gbp',
    currency: 'GBP',
    rate: null,
    balanceKind: 'lessons',
    prepaid: 3,
    debt: 2,
  });

  const movements = [
    movement({
      id: 'usd-in',
      studentId: 'usd',
      kind: 'replenish',
      balanceKind: 'money',
      prepaidDelta: 50,
    }),
    movement({
      id: 'usd-charge',
      studentId: 'usd',
      kind: 'lesson_charge',
      balanceKind: 'money',
      debtDelta: 20,
    }),
    movement({
      id: 'eur-in',
      studentId: 'eur',
      kind: 'replenish',
      balanceKind: 'lessons',
      prepaidDelta: 2,
    }),
    movement({
      id: 'eur-charge',
      studentId: 'eur',
      kind: 'lesson_charge',
      balanceKind: 'lessons',
      debtDelta: 1,
    }),
    movement({
      id: 'gbp-in',
      studentId: 'gbp',
      kind: 'replenish',
      balanceKind: 'lessons',
      prepaidDelta: 5,
    }),
    movement({
      id: 'manual',
      studentId: 'usd',
      kind: 'manual',
      prepaidDelta: 999,
      debtDelta: 999,
    }),
    movement({
      id: 'orphan',
      studentId: 'missing',
      kind: 'replenish',
      prepaidDelta: 80,
    }),
  ];

  it('returns nothing when there are no students and no known movements', () => {
    expect(computeFinanceByCurrency([], [], null)).toEqual([]);
  });

  it('converts lesson balances by rate and skips conversion when the rate is null', () => {
    const rows = computeFinanceByCurrency(movements, [usd, eur, gbp], null);
    expect(rows).toEqual([
      {
        currency: 'EUR',
        replenishments: 30,
        lessonCharges: 15,
        totalPrepaid: 60,
        totalDebt: 15,
        netPortfolio: 45,
        studentCount: 1,
      },
      {
        currency: 'GBP',
        replenishments: 0,
        lessonCharges: 0,
        totalPrepaid: 0,
        totalDebt: 0,
        netPortfolio: 0,
        studentCount: 1,
      },
      {
        currency: 'USD',
        replenishments: 50,
        lessonCharges: 20,
        totalPrepaid: 100,
        totalDebt: 40,
        netPortfolio: 60,
        studentCount: 1,
      },
    ]);
  });

  it('limits portfolio balances to the selected student while still reading every movement', () => {
    const rows = computeFinanceByCurrency(movements, [usd, eur, gbp], 'usd');
    expect(rows).toEqual([
      {
        currency: 'EUR',
        replenishments: 30,
        lessonCharges: 15,
        totalPrepaid: 0,
        totalDebt: 0,
        netPortfolio: 0,
        studentCount: 0,
      },
      {
        currency: 'GBP',
        replenishments: 0,
        lessonCharges: 0,
        totalPrepaid: 0,
        totalDebt: 0,
        netPortfolio: 0,
        studentCount: 0,
      },
      {
        currency: 'USD',
        replenishments: 50,
        lessonCharges: 20,
        totalPrepaid: 100,
        totalDebt: 40,
        netPortfolio: 60,
        studentCount: 1,
      },
    ]);
  });

  it('sums students who share a currency even without movements', () => {
    const second = stubStudent({
      id: 'usd-2',
      currency: 'USD',
      balanceKind: 'money',
      prepaid: 5,
      debt: 1,
    });
    expect(computeFinanceByCurrency([], [usd, second], null)).toEqual([
      {
        currency: 'USD',
        replenishments: 0,
        lessonCharges: 0,
        totalPrepaid: 105,
        totalDebt: 41,
        netPortfolio: 64,
        studentCount: 2,
      },
    ]);
  });
});

describe('computeReplenishmentIncomeTimeline', () => {
  const money = stubStudent({ id: 'money', rate: 20, balanceKind: 'money', currency: 'USD' });
  const lessons = stubStudent({ id: 'lessons', rate: 20, balanceKind: 'lessons', currency: 'EUR' });
  const noRate = stubStudent({ id: 'no-rate', rate: null, balanceKind: 'money', currency: 'GBP' });

  const movements = [
    movement({
      id: 'money-day',
      studentId: 'money',
      kind: 'replenish',
      balanceKind: 'money',
      prepaidDelta: 40,
      occurredAt: '2026-03-02T10:00:00.000Z',
    }),
    movement({
      id: 'lessons-next',
      studentId: 'lessons',
      kind: 'replenish',
      balanceKind: 'lessons',
      prepaidDelta: 3,
      occurredAt: '2026-03-02T21:30:00.000Z',
    }),
    movement({
      id: 'zero',
      studentId: 'lessons',
      kind: 'replenish',
      balanceKind: 'lessons',
      prepaidDelta: 0,
      occurredAt: '2026-03-02T10:00:00.000Z',
    }),
    movement({
      id: 'negative',
      studentId: 'lessons',
      kind: 'replenish',
      balanceKind: 'lessons',
      prepaidDelta: -2,
      occurredAt: '2026-03-04T10:00:00.000Z',
    }),
    movement({
      id: 'no-rate',
      studentId: 'no-rate',
      kind: 'replenish',
      balanceKind: 'money',
      prepaidDelta: 100,
      occurredAt: '2026-03-02T10:00:00.000Z',
    }),
    movement({
      id: 'charge',
      studentId: 'money',
      kind: 'lesson_charge',
      prepaidDelta: 0,
      debtDelta: 20,
      occurredAt: '2026-03-02T10:00:00.000Z',
    }),
    movement({
      id: 'next-week',
      studentId: 'money',
      kind: 'replenish',
      balanceKind: 'money',
      prepaidDelta: 20,
      occurredAt: '2026-03-08T21:30:00.000Z',
    }),
  ];

  it('returns no buckets when nothing replenishes lessons', () => {
    expect(computeReplenishmentIncomeTimeline([], [money], TZ, false, null)).toEqual([]);

    const dated = computeReplenishmentIncomeTimeline(
      [
        movement({
          id: 'backdated',
          studentId: 'money',
          kind: 'replenish',
          balanceKind: 'money',
          prepaidDelta: 40,
          occurredAt: '2026-03-25T11:00:00.000Z',
          receivedOn: '2026-02-10',
        }),
      ],
      [money],
      TZ,
      false,
      null,
    );
    expect(dated.map((b) => b.key)).toEqual(['2026-02-10']);
  });

  it('converts money replenishments to lessons and skips non-positive or unpriced rows', () => {
    const buckets = computeReplenishmentIncomeTimeline(
      movements,
      [money, lessons, noRate],
      TZ,
      false,
      null,
    );
    expect(buckets).toEqual([
      { key: '2026-03-02', label: '2 мар', lessons: 2 },
      { key: '2026-03-03', label: '3 мар', lessons: 3 },
      { key: '2026-03-09', label: '9 мар', lessons: 1 },
    ]);
    expect(totalReplenishmentLessons(buckets)).toBe(6);
    expect(totalReplenishmentLessons([])).toBe(0);
  });

  it('filters by student and groups into week starts', () => {
    const buckets = computeReplenishmentIncomeTimeline(
      movements,
      [money, lessons, noRate],
      TZ,
      true,
      'money',
    );
    expect(buckets).toEqual([
      { key: '2026-03-02', label: '2 мар', lessons: 2 },
      { key: '2026-03-09', label: '9 мар', lessons: 1 },
    ]);
    expect(totalReplenishmentLessons(buckets)).toBe(3);
  });
});

describe('fmtPct', () => {
  it('renders a dash for a missing rate and rounds the percent', () => {
    expect(fmtPct(null)).toBe('—');
    expect(fmtPct(0)).toBe('0%');
    expect(fmtPct(1)).toBe('100%');
    expect(fmtPct(1 / 3)).toBe('33%');
    expect(fmtPct(0.335)).toBe('34%');
    expect(fmtPct(0.005)).toBe('1%');
  });
});

describe('shouldBucketByWeek', () => {
  it('stays on days through 45 days and switches just past that', () => {
    expect(shouldBucketByWeek('2026-01-01T00:00:00.000Z', '2026-01-01T00:00:00.000Z')).toBe(false);
    expect(shouldBucketByWeek('2026-01-01T00:00:00.000Z', '2026-02-14T00:00:00.000Z')).toBe(false);
    expect(shouldBucketByWeek('2026-01-01T00:00:00.000Z', '2026-02-15T00:00:00.000Z')).toBe(false);
    expect(shouldBucketByWeek('2026-01-01T00:00:00.000Z', '2026-02-15T00:00:00.001Z')).toBe(true);
    expect(shouldBucketByWeek('2026-01-01T00:00:00.000Z', '2026-02-16T00:00:00.000Z')).toBe(true);
    expect(shouldBucketByWeek('2026-02-16T00:00:00.000Z', '2026-01-01T00:00:00.000Z')).toBe(false);
  });
});

describe('portfolioSummary', () => {
  const students = [
    stubStudent({ id: 'debt', debt: 10, prepaid: 0, balanceKind: 'money' }),
    stubStudent({ id: 'pre', debt: 0, prepaid: 5, balanceKind: 'lessons' }),
    stubStudent({ id: 'both', debt: 2, prepaid: 3, balanceKind: 'lessons' }),
    stubStudent({ id: 'flat', debt: 0, prepaid: 0, balanceKind: 'money' }),
  ];

  it('counts debt, prepaid, and lesson-balance students', () => {
    expect(portfolioSummary(students, null)).toEqual({
      withDebt: 2,
      withPrepaid: 2,
      lessonBalance: 2,
      total: 4,
    });
  });

  it('limits the counts to one student', () => {
    expect(portfolioSummary(students, 'debt')).toEqual({
      withDebt: 1,
      withPrepaid: 0,
      lessonBalance: 0,
      total: 1,
    });
    expect(portfolioSummary(students, 'missing')).toEqual({
      withDebt: 0,
      withPrepaid: 0,
      lessonBalance: 0,
      total: 0,
    });
    expect(portfolioSummary([], null)).toEqual({
      withDebt: 0,
      withPrepaid: 0,
      lessonBalance: 0,
      total: 0,
    });
  });
});
