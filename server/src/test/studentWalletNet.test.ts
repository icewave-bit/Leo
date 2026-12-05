import { describe, expect, it } from 'vitest';
import { studentDebtMoneyNet, studentWalletNet } from '../studentWalletNet.js';

describe('studentWalletNet', () => {
  it('is prepaid minus debt, including negative and zero', () => {
    expect(studentWalletNet({ prepaid: 5, debt: 2 })).toBe(3);
    expect(studentWalletNet({ prepaid: 2, debt: 5 })).toBe(-3);
    expect(studentWalletNet({ prepaid: 0, debt: 0 })).toBe(0);
    expect(studentWalletNet({ prepaid: 4, debt: 4 })).toBe(0);
  });
});

describe('studentDebtMoneyNet', () => {
  it('rounds a money-kind net to cents', () => {
    expect(
      studentDebtMoneyNet({ prepaid: 1.235, debt: 0, balanceKind: 'money', rate: null }),
    ).toBe(1.24);
    expect(
      studentDebtMoneyNet({ prepaid: 0, debt: 1.235, balanceKind: 'money', rate: 99 }),
    ).toBe(-1.24);
    expect(
      studentDebtMoneyNet({ prepaid: 1.004, debt: 0, balanceKind: 'money', rate: null }),
    ).toBe(1);
    expect(
      studentDebtMoneyNet({ prepaid: 10.555, debt: 0, balanceKind: 'money', rate: null }),
    ).toBe(10.56);
  });

  it('converts a lessons-kind net by a positive rate, then rounds to cents', () => {
    expect(
      studentDebtMoneyNet({ prepaid: 3, debt: 1, balanceKind: 'lessons', rate: 12.5 }),
    ).toBe(25);
    expect(
      studentDebtMoneyNet({ prepaid: 1, debt: 0, balanceKind: 'lessons', rate: 2.345 }),
    ).toBe(2.35);
    expect(
      studentDebtMoneyNet({ prepaid: 1.5, debt: 0, balanceKind: 'lessons', rate: 3.335 }),
    ).toBe(5);
  });

  it('rounds the raw net when a lessons-kind rate is null or not positive', () => {
    expect(
      studentDebtMoneyNet({ prepaid: 1.236, debt: 0, balanceKind: 'lessons', rate: null }),
    ).toBe(1.24);
    expect(
      studentDebtMoneyNet({ prepaid: 1.236, debt: 0, balanceKind: 'lessons', rate: 0 }),
    ).toBe(1.24);
    expect(
      studentDebtMoneyNet({ prepaid: 1.236, debt: 0, balanceKind: 'lessons', rate: -5 }),
    ).toBe(1.24);
  });
});
