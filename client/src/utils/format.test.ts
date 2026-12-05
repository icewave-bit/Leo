import { describe, expect, it } from 'vitest';
import {
  fmtBalanceAmount,
  fmtBalanceNet,
  lessonCountLabel,
  studentCountLabel,
} from './format';

/** Same sign `fmtBalanceNet` prefixes onto a negative net. */
const MINUS = '\u2212';

describe('lessonCountLabel', () => {
  it('uses урок for 1 and 21', () => {
    expect(lessonCountLabel(1)).toBe('1 урок');
    expect(lessonCountLabel(21)).toBe('21 урок');
  });

  it('uses урока for 2', () => {
    expect(lessonCountLabel(2)).toBe('2 урока');
  });

  it('uses уроков for 5 and 11', () => {
    expect(lessonCountLabel(5)).toBe('5 уроков');
    expect(lessonCountLabel(11)).toBe('11 уроков');
  });
});

describe('studentCountLabel', () => {
  it('uses ученик for 1 and 21', () => {
    expect(studentCountLabel(1)).toBe('1 ученик');
    expect(studentCountLabel(21)).toBe('21 ученик');
  });

  it('uses ученика for 2', () => {
    expect(studentCountLabel(2)).toBe('2 ученика');
  });

  it('uses учеников for 5 and 11', () => {
    expect(studentCountLabel(5)).toBe('5 учеников');
    expect(studentCountLabel(11)).toBe('11 учеников');
  });
});

describe('fmtBalanceAmount', () => {
  it('formats a lesson balance with the lesson count label', () => {
    expect(fmtBalanceAmount(1, 'lessons', 'RUB')).toBe('1 урок');
    expect(fmtBalanceAmount(5, 'lessons', 'EUR')).toBe('5 уроков');
  });

  it('formats a money balance with the currency symbol', () => {
    expect(fmtBalanceAmount(500, 'money', 'RUB')).toBe('500\u202F₽');
    expect(fmtBalanceAmount(500, 'money', 'EUR')).toBe('€500');
    expect(fmtBalanceAmount(1500, 'money', 'BYN')).toBe('1\u00A0500\u202FBr');
  });
});

describe('fmtBalanceNet', () => {
  it('returns 0 when prepaid equals debt', () => {
    expect(fmtBalanceNet(3, 3, 'lessons', 'RUB')).toBe('0');
    expect(fmtBalanceNet(100, 100, 'money', 'EUR')).toBe('0');
  });

  it('prefixes a positive net with +', () => {
    expect(fmtBalanceNet(5, 3, 'lessons', 'RUB')).toBe('+2 урока');
    expect(fmtBalanceNet(800, 300, 'money', 'RUB')).toBe('+500\u202F₽');
  });

  it('prefixes a negative net with the unicode minus', () => {
    expect(fmtBalanceNet(1, 2, 'lessons', 'RUB')).toBe(`${MINUS}1 урок`);
    expect(fmtBalanceNet(0, 11, 'lessons', 'RUB')).toBe(`${MINUS}11 уроков`);
    expect(fmtBalanceNet(100, 600, 'money', 'EUR')).toBe(`${MINUS}€500`);
  });

  it('subtracts debt from prepaid', () => {
    expect(fmtBalanceNet(21, 0, 'lessons', 'RUB')).toBe('+21 урок');
    expect(fmtBalanceNet(4, 9, 'lessons', 'RUB')).toBe(`${MINUS}5 уроков`);
    expect(fmtBalanceNet(2000, 500, 'money', 'BYN')).toBe('+1\u00A0500\u202FBr');
  });
});
