import { describe, expect, it } from 'vitest';
import {
  completedPayHint,
  lessonChargeUnits,
  lessonDebtClosed,
  lessonHasOpenDebt,
  lessonPayToggleDisabled,
  studentNetBalance,
  wouldCoverFromPrepaid,
} from './lessonPay';
import type { ViewLesson } from './schedule';
import { stubStudent } from './testFixtures';

function viewLesson(overrides: Partial<ViewLesson> = {}): ViewLesson {
  return {
    id: 'lesson-1',
    studentId: 'student-1',
    startUtc: '2026-03-10T10:00:00.000Z',
    durationMin: 60,
    day: 0,
    start: 10,
    dur: 1,
    academicUnits: 1,
    status: 'completed',
    paid: false,
    balanceCharged: false,
    chargeDebtDelta: 0,
    balancePaidApplied: false,
    recurringScheduleId: null,
    type: 'solo',
    notes: null,
    ...overrides,
  };
}

describe('studentNetBalance', () => {
  it('subtracts debt from prepaid', () => {
    expect(studentNetBalance(stubStudent({ prepaid: 100, debt: 30 }))).toBe(70);
    expect(studentNetBalance(stubStudent({ prepaid: 10, debt: 25 }))).toBe(-15);
    expect(studentNetBalance(stubStudent())).toBe(0);
  });
});

describe('lessonChargeUnits', () => {
  it('returns null for a group attendee', () => {
    const group = stubStudent({
      group: true,
      balanceKind: 'money',
      rate: 40,
    });
    const payer = stubStudent({
      id: 'payer-1',
      balanceKind: 'money',
      rate: 20,
    });
    expect(lessonChargeUnits(group, 1)).toBeNull();
    expect(lessonChargeUnits(group, 2, payer)).toBeNull();
  });

  it('charges attendee rate times units for a money wallet', () => {
    const student = stubStudent({ balanceKind: 'money', rate: 12 });
    expect(lessonChargeUnits(student, 1)).toBe(12);
    expect(lessonChargeUnits(student, 2)).toBe(24);
  });

  it('returns null for a money wallet when the attendee rate is null', () => {
    const student = stubStudent({ balanceKind: 'money', rate: null });
    expect(lessonChargeUnits(student, 1)).toBeNull();
    expect(lessonChargeUnits(student, 2)).toBeNull();
  });

  it('charges the attendee rate in money and ignores the payer rate', () => {
    const attendee = stubStudent({ rate: 40 });
    const payer = stubStudent({ id: 'payer-1', rate: 20 });
    expect(lessonChargeUnits(attendee, 1, payer)).toBe(40);
    expect(lessonChargeUnits(attendee, 2, payer)).toBe(80);
    expect(lessonChargeUnits(stubStudent({ rate: null }), 1, payer)).toBeNull();
    expect(lessonChargeUnits(stubStudent({ rate: 0 }), 2)).toBeNull();
  });
});

describe('wouldCoverFromPrepaid', () => {
  it('is true when net balance covers the charge, including an exact match', () => {
    const enough = stubStudent({
      balanceKind: 'money',
      rate: 12,
      prepaid: 100,
      debt: 0,
    });
    expect(wouldCoverFromPrepaid(enough, 1)).toBe(true);
    expect(wouldCoverFromPrepaid(enough, 2)).toBe(true);

    const exact = stubStudent({
      balanceKind: 'money',
      rate: 12,
      prepaid: 12,
      debt: 0,
    });
    expect(wouldCoverFromPrepaid(exact, 1)).toBe(true);

    const noPositiveRate = stubStudent({
      rate: null,
      prepaid: 2,
      debt: 0,
    });
    expect(wouldCoverFromPrepaid(noPositiveRate, 2)).toBeNull();
  });

  it('is false when net balance is short of the charge', () => {
    const short = stubStudent({
      balanceKind: 'money',
      rate: 12,
      prepaid: 5,
      debt: 0,
    });
    expect(wouldCoverFromPrepaid(short, 1)).toBe(false);

    const reducedByDebt = stubStudent({
      balanceKind: 'money',
      rate: 12,
      prepaid: 20,
      debt: 10,
    });
    expect(wouldCoverFromPrepaid(reducedByDebt, 1)).toBe(false);

    const lessonsShort = stubStudent({
      balanceKind: 'lessons',
      rate: 20,
      prepaid: 1,
      debt: 0,
    });
    const priceyAttendee = stubStudent({ rate: 40 });
    expect(wouldCoverFromPrepaid(priceyAttendee, 1, lessonsShort)).toBe(false);
  });

  it('returns null when the charge cannot be computed', () => {
    const noRate = stubStudent({ balanceKind: 'money', rate: null, prepaid: 100 });
    expect(wouldCoverFromPrepaid(noRate, 1)).toBeNull();

    const group = stubStudent({ group: true, rate: 40, prepaid: 1000 });
    expect(wouldCoverFromPrepaid(group, 1)).toBeNull();
    expect(
      wouldCoverFromPrepaid(
        group,
        2,
        stubStudent({ id: 'payer-1', balanceKind: 'money', rate: 20, prepaid: 1000 }),
      ),
    ).toBeNull();
  });

  it('compares the payer wallet balance, not the attendee balance', () => {
    const child = stubStudent({
      id: 'child-1',
      balanceKind: 'money',
      rate: 20,
      prepaid: 0,
      debt: 0,
    });
    const payer = stubStudent({
      id: 'payer-1',
      balanceKind: 'money',
      rate: 50,
      prepaid: 100,
      debt: 0,
    });
    expect(wouldCoverFromPrepaid(child, 1)).toBe(false);
    expect(wouldCoverFromPrepaid(child, 1, payer)).toBe(true);
  });
});

describe('lessonHasOpenDebt', () => {
  it('is true only when charged, unpaid, and the debt delta is positive', () => {
    expect(
      lessonHasOpenDebt(
        viewLesson({
          balanceCharged: true,
          balancePaidApplied: false,
          chargeDebtDelta: 5,
        }),
      ),
    ).toBe(true);
  });

  it('is false when the lesson was not charged, payment was applied, or delta is not positive', () => {
    expect(
      lessonHasOpenDebt(
        viewLesson({
          balanceCharged: false,
          balancePaidApplied: false,
          chargeDebtDelta: 5,
        }),
      ),
    ).toBe(false);
    expect(
      lessonHasOpenDebt(
        viewLesson({
          balanceCharged: true,
          balancePaidApplied: true,
          chargeDebtDelta: 5,
        }),
      ),
    ).toBe(false);
    expect(
      lessonHasOpenDebt(
        viewLesson({
          balanceCharged: true,
          balancePaidApplied: false,
          chargeDebtDelta: 0,
        }),
      ),
    ).toBe(false);
    expect(
      lessonHasOpenDebt(
        viewLesson({
          balanceCharged: true,
          balancePaidApplied: false,
          chargeDebtDelta: -1,
        }),
      ),
    ).toBe(false);
  });
});

describe('lessonDebtClosed', () => {
  it('is false when the lesson is not completed', () => {
    const charged = {
      balanceCharged: true,
      balancePaidApplied: true,
      chargeDebtDelta: 0,
      paid: true,
    };
    expect(lessonDebtClosed(viewLesson({ ...charged, status: 'planned' }))).toBe(false);
    expect(lessonDebtClosed(viewLesson({ ...charged, status: 'cancelled' }))).toBe(false);
    expect(lessonDebtClosed(viewLesson({ ...charged, status: 'no-show' }))).toBe(false);
  });

  it('is false when a completed lesson was not charged', () => {
    expect(
      lessonDebtClosed(
        viewLesson({
          status: 'completed',
          balanceCharged: false,
          chargeDebtDelta: 0,
          balancePaidApplied: false,
        }),
      ),
    ).toBe(false);
  });

  it('is false when a completed charged lesson still has open debt', () => {
    expect(
      lessonDebtClosed(
        viewLesson({
          status: 'completed',
          balanceCharged: true,
          balancePaidApplied: false,
          chargeDebtDelta: 8,
        }),
      ),
    ).toBe(false);
  });

  it('is true when a completed charged lesson has no open debt', () => {
    expect(
      lessonDebtClosed(
        viewLesson({
          status: 'completed',
          balanceCharged: true,
          balancePaidApplied: false,
          chargeDebtDelta: 0,
        }),
      ),
    ).toBe(true);
    expect(
      lessonDebtClosed(
        viewLesson({
          status: 'completed',
          balanceCharged: true,
          balancePaidApplied: true,
          chargeDebtDelta: 8,
        }),
      ),
    ).toBe(true);
  });
});

describe('lessonPayToggleDisabled', () => {
  it('disables the toggle only for planned lessons', () => {
    expect(lessonPayToggleDisabled('planned')).toBe(true);
    expect(lessonPayToggleDisabled('completed')).toBe(false);
    expect(lessonPayToggleDisabled('cancelled')).toBe(false);
    expect(lessonPayToggleDisabled('no-show')).toBe(false);
  });
});

describe('completedPayHint', () => {
  it('describes a paid lesson', () => {
    expect(completedPayHint(viewLesson({ paid: true }))).toBe(
      'Оплачен — уроки на балансе или получена оплата',
    );
  });

  it('describes an unpaid lesson as debt', () => {
    expect(completedPayHint(viewLesson({ paid: false, status: 'completed' }))).toBe(
      'Урок в долг — отметьте, когда ученик заплатил',
    );
    expect(completedPayHint(viewLesson({ paid: false, status: 'planned' }))).toBe(
      'Урок в долг — отметьте, когда ученик заплатил',
    );
  });
});
