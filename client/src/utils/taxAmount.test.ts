import { describe, expect, it } from 'vitest';
import type { TaxReplenishment } from '../api/types';
import { taxFromBase, taxRowBase } from './taxAmount';

function stubRow(patch: Partial<TaxReplenishment> = {}): TaxReplenishment {
  return {
    movementId: 'm1',
    studentId: 's1',
    studentName: 'Ann',
    occurredAt: '2026-01-15T10:00:00.000Z',
    replenishmentDate: '2026-01-15',
    balanceKind: 'money',
    sourceAmount: 100,
    amount: 100,
    currency: 'EUR',
    amountByn: 325.5,
    nbrbRate: 3.25,
    nbrbScale: 1,
    conversionError: null,
    taxPaid: false,
    comment: '',
    ...patch,
  };
}

describe('taxFromBase', () => {
  it('returns the rate as a percent of the base', () => {
    expect(taxFromBase(200, 13)).toBe(26);
  });

  it('rounds the result to cents', () => {
    expect(taxFromBase(10.555, 10)).toBe(1.06);
    expect(taxFromBase(100, 13.335)).toBe(13.34);
  });

  it('returns 0 when the rate is 0', () => {
    expect(taxFromBase(100, 0)).toBe(0);
  });

  it('returns 0 when the base is 0', () => {
    expect(taxFromBase(0, 13)).toBe(0);
  });
});

describe('taxRowBase', () => {
  it('uses amountByn when the display currency is BYN', () => {
    expect(taxRowBase(stubRow({ amountByn: 325.5, amount: 100 }), 'BYN')).toBe(325.5);
    expect(taxRowBase(stubRow({ amountByn: null }), 'BYN')).toBeNull();
    expect(
      taxRowBase(stubRow({ amountByn: 10, conversionError: 'Нет курса НБРБ' }), 'BYN'),
    ).toBe(10);
  });

  it('uses amount when display currency is none and amount is greater than 0', () => {
    expect(taxRowBase(stubRow({ amount: 80, amountByn: 325.5 }), 'none')).toBe(80);
  });

  it('returns null when conversion failed and display currency is none', () => {
    expect(
      taxRowBase(
        stubRow({ amount: 80, conversionError: 'Нет курса НБРБ для EUR' }),
        'none',
      ),
    ).toBeNull();
  });

  it('returns null when amount is 0 and display currency is none', () => {
    expect(taxRowBase(stubRow({ amount: 0, amountByn: 0 }), 'none')).toBeNull();
  });
});
