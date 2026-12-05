import { describe, expect, it } from 'vitest';
import {
  balanceDeltaAsLessons,
  balanceDeltaAsMoney,
  balanceNetAsLessons,
  balanceNetAsMoney,
  balanceNetFromParts,
  convertBalanceField,
  convertBalanceNet,
  formatBalanceNetInput,
  parseBalanceNetInput,
  partsFromBalanceNet,
  roundMoney,
} from './balanceConvert';

describe('roundMoney', () => {
  it('rounds to the nearest cent', () => {
    expect(roundMoney(10.126)).toBe(10.13);
    expect(roundMoney(10.124)).toBe(10.12);
    expect(roundMoney(1.225)).toBe(1.23);
    expect(roundMoney(-1.225)).toBe(-1.23);
    expect(roundMoney(-10.126)).toBe(-10.13);
    expect(roundMoney(0)).toBe(0);
    expect(roundMoney(10)).toBe(10);
  });
});

describe('convertBalanceField', () => {
  it('returns the amount unchanged when the kind does not change', () => {
    expect(convertBalanceField(1.239, 'money', 'money', 99)).toBe(1.239);
    expect(convertBalanceField(1.9, 'lessons', 'lessons', 0)).toBe(1.9);
    expect(convertBalanceField(-4.2, 'lessons', 'lessons', -3)).toBe(-4.2);
  });

  it('converts lessons to money and rounds to cents', () => {
    expect(convertBalanceField(3, 'lessons', 'money', 12.5)).toBe(37.5);
    expect(convertBalanceField(1, 'lessons', 'money', 10.126)).toBe(10.13);
    expect(convertBalanceField(0, 'lessons', 'money', 15)).toBe(0);
    expect(convertBalanceField(-2, 'lessons', 'money', 10)).toBe(-20);
  });

  it('converts money to lessons and rounds to an integer', () => {
    expect(convertBalanceField(100, 'money', 'lessons', 20)).toBe(5);
    expect(convertBalanceField(15, 'money', 'lessons', 10)).toBe(2);
    expect(convertBalanceField(25, 'money', 'lessons', 10)).toBe(3);
    expect(convertBalanceField(-25, 'money', 'lessons', 10)).toBe(-2);
    expect(convertBalanceField(0, 'money', 'lessons', 10)).toBe(0);
  });
});

describe('balanceNetAsLessons', () => {
  it('returns prepaid minus debt without rounding when stored in lessons', () => {
    expect(balanceNetAsLessons(10, 3, 'lessons', null)).toBe(7);
    expect(balanceNetAsLessons(10.4, 3.1, 'lessons', 0)).toBeCloseTo(7.3);
    expect(balanceNetAsLessons(2, 5, 'lessons', -1)).toBe(-3);
  });

  it('divides a money net by a positive rate', () => {
    expect(balanceNetAsLessons(100, 20, 'money', 10)).toBe(8);
    expect(balanceNetAsLessons(0, 50, 'money', 10)).toBe(-5);
    expect(balanceNetAsLessons(0, 0, 'money', 10)).toBe(0);
  });

  it('returns null when a money balance has a null, zero, or negative rate', () => {
    expect(balanceNetAsLessons(100, 20, 'money', null)).toBeNull();
    expect(balanceNetAsLessons(100, 20, 'money', 0)).toBeNull();
    expect(balanceNetAsLessons(100, 20, 'money', -5)).toBeNull();
  });
});

describe('balanceNetAsMoney', () => {
  it('returns prepaid minus debt without rounding when stored in money', () => {
    expect(balanceNetAsMoney(100, 20, 'money', null)).toBe(80);
    expect(balanceNetAsMoney(10.126, 0.001, 'money', 0)).toBeCloseTo(10.125);
    expect(balanceNetAsMoney(2, 5, 'money', -8)).toBe(-3);
  });

  it('multiplies a lessons net by a positive rate and rounds to cents', () => {
    expect(balanceNetAsMoney(10, 3, 'lessons', 12.5)).toBe(87.5);
    expect(balanceNetAsMoney(2, 5, 'lessons', 10)).toBe(-30);
    expect(balanceNetAsMoney(1, 0, 'lessons', 10.126)).toBe(10.13);
  });

  it('returns null when a lessons balance has a null, zero, or negative rate', () => {
    expect(balanceNetAsMoney(10, 3, 'lessons', null)).toBeNull();
    expect(balanceNetAsMoney(10, 3, 'lessons', 0)).toBeNull();
    expect(balanceNetAsMoney(10, 3, 'lessons', -4)).toBeNull();
  });
});

describe('balanceNetFromParts', () => {
  it('rounds a lessons net to an integer', () => {
    expect(balanceNetFromParts(10.6, 3, 'lessons')).toBe(8);
    expect(balanceNetFromParts(10.4, 3, 'lessons')).toBe(7);
    expect(balanceNetFromParts(1.5, 0, 'lessons')).toBe(2);
    expect(balanceNetFromParts(0, 1.5, 'lessons')).toBe(-1);
    expect(balanceNetFromParts(4, 4, 'lessons')).toBe(0);
  });

  it('rounds a money net to cents', () => {
    expect(balanceNetFromParts(10.126, 0, 'money')).toBe(10.13);
    expect(balanceNetFromParts(10, 0.004, 'money')).toBe(10);
    expect(balanceNetFromParts(1, 1.225, 'money')).toBe(-0.23);
    expect(balanceNetFromParts(5, 5, 'money')).toBe(0);
  });
});

describe('partsFromBalanceNet', () => {
  it('puts a non-negative net in prepaid and keeps debt at zero', () => {
    expect(partsFromBalanceNet(3.4, 'lessons')).toEqual({ prepaid: 3, debt: 0 });
    expect(partsFromBalanceNet(3.5, 'lessons')).toEqual({ prepaid: 4, debt: 0 });
    expect(partsFromBalanceNet(10.126, 'money')).toEqual({ prepaid: 10.13, debt: 0 });
    expect(partsFromBalanceNet(0, 'money')).toEqual({ prepaid: 0, debt: 0 });
    const tiny = partsFromBalanceNet(-0.004, 'money');
    expect(tiny.debt).toBe(0);
    expect(Object.is(tiny.prepaid, -0)).toBe(true);
  });

  it('stores a negative net as debt instead of negative prepaid', () => {
    expect(partsFromBalanceNet(-3.4, 'lessons')).toEqual({ prepaid: 0, debt: 3 });
    expect(partsFromBalanceNet(-3.5, 'lessons')).toEqual({ prepaid: 0, debt: 3 });
    expect(partsFromBalanceNet(-3.6, 'lessons')).toEqual({ prepaid: 0, debt: 4 });
    expect(partsFromBalanceNet(-10.126, 'money')).toEqual({ prepaid: 0, debt: 10.13 });
    expect(partsFromBalanceNet(-1.225, 'money')).toEqual({ prepaid: 0, debt: 1.23 });
  });
});

describe('parseBalanceNetInput', () => {
  it('parses a non-numeric string as zero', () => {
    expect(parseBalanceNetInput('abc', 'lessons')).toBe(0);
    expect(parseBalanceNetInput('abc', 'money')).toBe(0);
    expect(parseBalanceNetInput('10,5', 'money')).toBe(0);
    expect(parseBalanceNetInput('NaN', 'lessons')).toBe(0);
  });

  it('rounds lessons input to an integer and money input to cents', () => {
    expect(parseBalanceNetInput('3.6', 'lessons')).toBe(4);
    expect(parseBalanceNetInput('3.4', 'lessons')).toBe(3);
    expect(parseBalanceNetInput('-2.6', 'lessons')).toBe(-3);
    expect(parseBalanceNetInput('-1.5', 'lessons')).toBe(-1);
    expect(parseBalanceNetInput('', 'lessons')).toBe(0);
    expect(parseBalanceNetInput('10.126', 'money')).toBe(10.13);
    expect(parseBalanceNetInput('-10.126', 'money')).toBe(-10.13);
    expect(parseBalanceNetInput('-1.225', 'money')).toBe(-1.23);
  });
});

describe('formatBalanceNetInput', () => {
  it('formats the rounded signed net, including mixed prepaid and debt', () => {
    expect(formatBalanceNetInput(10, 3, 'lessons')).toBe('7');
    expect(formatBalanceNetInput(2, 5, 'lessons')).toBe('-3');
    expect(formatBalanceNetInput(1.6, 0, 'lessons')).toBe('2');
    expect(formatBalanceNetInput(0, 1.5, 'lessons')).toBe('-1');
    expect(formatBalanceNetInput(10.126, 0, 'money')).toBe('10.13');
    expect(formatBalanceNetInput(0, 10.126, 'money')).toBe('-10.13');
    expect(formatBalanceNetInput(80.004, 20, 'money')).toBe('60');
  });
});

describe('balanceDeltaAsMoney', () => {
  it('returns a money amount unchanged', () => {
    expect(balanceDeltaAsMoney(10.555, 'money', null)).toBe(10.555);
    expect(balanceDeltaAsMoney(-4, 'money', 0)).toBe(-4);
  });

  it('converts a lessons delta with a positive rate and rounds to cents', () => {
    expect(balanceDeltaAsMoney(2, 'lessons', 12.5)).toBe(25);
    expect(balanceDeltaAsMoney(1, 'lessons', 10.126)).toBe(10.13);
    expect(balanceDeltaAsMoney(-3, 'lessons', 10)).toBe(-30);
    expect(balanceDeltaAsMoney(0, 'lessons', 15)).toBe(0);
  });

  it('returns null for a lessons delta when the rate is null, zero, or negative', () => {
    expect(balanceDeltaAsMoney(2, 'lessons', null)).toBeNull();
    expect(balanceDeltaAsMoney(2, 'lessons', 0)).toBeNull();
    expect(balanceDeltaAsMoney(2, 'lessons', -1)).toBeNull();
  });
});

describe('balanceDeltaAsLessons', () => {
  it('returns a lessons amount unchanged', () => {
    expect(balanceDeltaAsLessons(2.7, 'lessons', null)).toBe(2.7);
    expect(balanceDeltaAsLessons(-4, 'lessons', 0)).toBe(-4);
  });

  it('converts a money delta with a positive rate and rounds to an integer', () => {
    expect(balanceDeltaAsLessons(100, 'money', 20)).toBe(5);
    expect(balanceDeltaAsLessons(25, 'money', 10)).toBe(3);
    expect(balanceDeltaAsLessons(-25, 'money', 10)).toBe(-2);
    expect(balanceDeltaAsLessons(0, 'money', 10)).toBe(0);
  });

  it('returns null for a money delta when the rate is null, zero, or negative', () => {
    expect(balanceDeltaAsLessons(25, 'money', null)).toBeNull();
    expect(balanceDeltaAsLessons(25, 'money', 0)).toBeNull();
    expect(balanceDeltaAsLessons(25, 'money', -10)).toBeNull();
  });
});

describe('convertBalanceNet', () => {
  it('rounds in place when the kind stays the same', () => {
    expect(convertBalanceNet(3.6, 'lessons', 'lessons', 100)).toBe(4);
    expect(convertBalanceNet(-3.6, 'lessons', 'lessons', 100)).toBe(-4);
    expect(convertBalanceNet(1.5, 'lessons', 'lessons', 10)).toBe(2);
    expect(convertBalanceNet(-1.5, 'lessons', 'lessons', 10)).toBe(-1);
    expect(convertBalanceNet(10.126, 'money', 'money', 0)).toBe(10.13);
    expect(convertBalanceNet(-10.126, 'money', 'money', -5)).toBe(-10.13);
  });

  it('converts a positive lessons net to prepaid money and a negative net to debt', () => {
    expect(convertBalanceNet(3, 'lessons', 'money', 10)).toBe(30);
    expect(convertBalanceNet(-3, 'lessons', 'money', 10)).toBe(-30);
    expect(convertBalanceNet(2.5, 'lessons', 'money', 10)).toBe(30);
    expect(convertBalanceNet(-2.5, 'lessons', 'money', 10)).toBe(-20);
    expect(convertBalanceNet(1, 'lessons', 'money', 10.126)).toBe(10.13);
  });

  it('converts a signed money net to integer lessons via prepaid or debt', () => {
    expect(convertBalanceNet(25, 'money', 'lessons', 10)).toBe(3);
    expect(convertBalanceNet(-25, 'money', 'lessons', 10)).toBe(-3);
    expect(convertBalanceNet(15, 'money', 'lessons', 10)).toBe(2);
    expect(convertBalanceNet(-15, 'money', 'lessons', 10)).toBe(-2);
    expect(convertBalanceNet(0, 'money', 'lessons', 10)).toBe(0);
  });

  it('keeps a mixed prepaid and debt net signed after conversion', () => {
    const lessonsNet = balanceNetFromParts(10, 4, 'lessons');
    const moneyNet = balanceNetFromParts(100, 40, 'money');
    expect(lessonsNet).toBe(6);
    expect(moneyNet).toBe(60);
    expect(convertBalanceNet(lessonsNet, 'lessons', 'money', 12.5)).toBe(75);
    expect(convertBalanceNet(moneyNet, 'money', 'lessons', 12.5)).toBe(5);
    expect(partsFromBalanceNet(convertBalanceNet(-6, 'lessons', 'money', 10), 'money')).toEqual({
      prepaid: 0,
      debt: 60,
    });
  });
});
