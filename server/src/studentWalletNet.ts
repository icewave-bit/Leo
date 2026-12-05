import type { Student } from './types.js';

export function studentWalletNet(s: Pick<Student, 'prepaid' | 'debt'>): number {
  return s.prepaid - s.debt;
}

export function studentDebtMoneyNet(
  s: Pick<Student, 'prepaid' | 'debt' | 'balanceKind' | 'rate'>,
): number {
  const net = s.prepaid - s.debt;
  if (s.balanceKind === 'lessons' && s.rate != null && s.rate > 0) {
    return Math.round(net * s.rate * 100) / 100;
  }
  return Math.round(net * 100) / 100;
}
