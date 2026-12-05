import { describe, expect, it } from 'vitest';
import { convertToByn, roundByn, type NbrbRate } from '../nbrb.js';

describe('roundByn', () => {
  it('leaves amounts that are already on a cent unchanged', () => {
    expect(roundByn(0)).toBe(0);
    expect(roundByn(10.5)).toBe(10.5);
    expect(roundByn(3.14)).toBe(3.14);
    expect(roundByn(0.1 + 0.2)).toBe(0.3);
  });

  it('rounds half-cents with Math.round (half away from zero on the cent)', () => {
    expect(roundByn(1.225)).toBe(1.23);
    expect(roundByn(2.675)).toBe(2.68);
    expect(roundByn(10.125)).toBe(10.13);
    expect(roundByn(0.005)).toBe(0.01);
    expect(roundByn(99.995)).toBe(100);
    expect(roundByn(-1.225)).toBe(-1.23);
  });

  it('rounds a half-cent that is not exact in binary down to the stored cent', () => {
    expect(roundByn(1.005)).toBe(1);
    expect(roundByn(1.004)).toBe(1);
    expect(roundByn(1234.567)).toBe(1234.57);
  });
});

describe('convertToByn', () => {
  const usd: NbrbRate = { Cur_OfficialRate: 3.276, Cur_Scale: 1 };
  const perHundred: NbrbRate = { Cur_OfficialRate: 3.27, Cur_Scale: 100 };

  it('rounds BYN and ignores the rate, including a missing rate', () => {
    expect(convertToByn(10.126, 'BYN', null)).toBe(10.13);
    expect(convertToByn(10.5, 'BYN', usd)).toBe(10.5);
    expect(convertToByn(1.225, 'BYN', perHundred)).toBe(1.23);
  });

  it('converts a foreign amount by official rate over scale, then rounds', () => {
    expect(convertToByn(1, 'USD', usd)).toBe(3.28);
    expect(convertToByn(250, 'RUB', perHundred)).toBe(8.18);
    expect(convertToByn(1000, 'JPY', { Cur_OfficialRate: 3.5, Cur_Scale: 100 })).toBe(35);
  });

  it('throws when a foreign currency has no rate', () => {
    expect(() => convertToByn(10, 'USD', null)).toThrow('Нет курса НБРБ для USD');
    expect(() => convertToByn(10, 'EUR', null)).toThrow(Error);
  });
});
