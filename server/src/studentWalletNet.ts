import type { Student } from './types.js';

export function studentWalletNet(s: Pick<Student, 'prepaid' | 'debt'>): number {
  return s.prepaid - s.debt;
}

export function studentDebtMoneyNet(s: Pick<Student, 'prepaid' | 'debt'>): number {
  return Math.round((s.prepaid - s.debt) * 100) / 100;
}
