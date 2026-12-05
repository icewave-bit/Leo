import { describe, expect, it } from 'vitest';
import {
  TIMEZONE_OPTIONS,
  TIMEZONES,
  coerceAppTimezone,
  isAppTimezone,
  nearestAppTimezone,
  timezoneOptionLabel,
} from './timezones';

describe('client timezone catalog helpers', () => {
  it('exposes one city per UTC band, west→east', () => {
    expect(TIMEZONES.length).toBe(TIMEZONE_OPTIONS.length);
    expect(TIMEZONES.length).toBeLessThanOrEqual(30);
    expect(new Set(TIMEZONE_OPTIONS.map((o) => o.utc)).size).toBe(TIMEZONE_OPTIONS.length);
    expect(TIMEZONES[0]).toBe('Pacific/Pago_Pago');
    expect(TIMEZONES.at(-1)).toBe('Pacific/Kiritimati');
    expect(isAppTimezone('Europe/Moscow')).toBe(true);
    expect(isAppTimezone('Europe/Minsk')).toBe(false);
  });

  it('coerces same-band cities onto the curated entry', () => {
    expect(coerceAppTimezone('Europe/Minsk')).toBe('Europe/Moscow');
    expect(coerceAppTimezone('Europe/Istanbul')).toBe('Europe/Moscow');
    expect(coerceAppTimezone('Europe/Amsterdam')).toBe('Europe/Berlin');
    expect(coerceAppTimezone('Europe/London')).toBe('UTC');
    expect(coerceAppTimezone('Etc/GMT')).toBe('UTC');
    expect(nearestAppTimezone('Asia/Hong_Kong')).toBe('Asia/Shanghai');
  });

  it('formats select labels as offset · city list', () => {
    expect(timezoneOptionLabel('UTC')).toBe('UTC±0 · UTC, Лондон, Рейкьявик');
    expect(timezoneOptionLabel('Europe/Moscow')).toBe(
      'UTC+3 · Москва, Минск, Стамбул, Найроби',
    );
  });
});
