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
  it('rounds the money net to cents', () => {
    expect(studentDebtMoneyNet({ prepaid: 1.235, debt: 0 })).toBe(1.24);
    expect(studentDebtMoneyNet({ prepaid: 0, debt: 1.235 })).toBe(-1.24);
    expect(studentDebtMoneyNet({ prepaid: 1.004, debt: 0 })).toBe(1);
    expect(studentDebtMoneyNet({ prepaid: 10.555, debt: 0 })).toBe(10.56);
    expect(studentDebtMoneyNet({ prepaid: 3, debt: 1 })).toBe(2);
  });
});
