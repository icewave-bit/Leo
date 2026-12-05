import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import {
  TIMEZONE_OPTIONS as serverOptions,
  TIMEZONES as serverTimezones,
  coerceAppTimezone,
  isAppTimezone,
  nearestAppTimezone,
  resolveAppTimezone,
  timezoneOptionLabel,
} from '../timezones.js';

const root = join(dirname(fileURLToPath(import.meta.url)), '../../..');

function extractClientIds(): string[] {
  const src = readFileSync(join(root, 'client/src/utils/timezones.ts'), 'utf8');
  const ids = [...src.matchAll(/id: '([^']+)'/g)].map((m) => m[1]!);
  if (ids.length === 0) throw new Error('client TIMEZONE_OPTIONS ids not found');
  return ids;
}

describe('timezone catalog', () => {
  it('keeps one city per UTC band on client and server', () => {
    expect(extractClientIds()).toEqual([...serverTimezones]);
    expect(serverTimezones.length).toBe(serverOptions.length);
    expect(serverTimezones.length).toBeLessThanOrEqual(30);

    const bands = serverOptions.map((o) => o.utc);
    expect(new Set(bands).size).toBe(bands.length);
  });

  it('is ordered west → east by UTC band (not alphabetically)', () => {
    expect(serverTimezones[0]).toBe('Pacific/Pago_Pago');
    expect(serverTimezones.at(-1)).toBe('Pacific/Kiritimati');
    expect(serverTimezones.indexOf('UTC')).toBeLessThan(serverTimezones.indexOf('Europe/Moscow'));
    expect(serverTimezones.indexOf('Europe/Moscow')).toBeLessThan(
      serverTimezones.indexOf('Asia/Tokyo'),
    );

    function bandMinutes(utc: string): number {
      if (utc === 'UTC±0') return 0;
      const m = /UTC([−+−-])(\d{1,2})(?::(\d{2}))?/.exec(utc);
      if (!m) throw new Error(utc);
      const sign = m[1] === '+' ? 1 : -1;
      return sign * (Number(m[2]) * 60 + Number(m[3] ?? 0));
    }

    for (let i = 1; i < serverOptions.length; i++) {
      expect(bandMinutes(serverOptions[i]!.utc)).toBeGreaterThan(
        bandMinutes(serverOptions[i - 1]!.utc),
      );
    }
  });

  it('labels list cities in the same UTC band', () => {
    expect(timezoneOptionLabel('Europe/Moscow')).toBe(
      'UTC+3 · Москва, Минск, Стамбул, Найроби',
    );
    expect(timezoneOptionLabel('Asia/Tokyo')).toBe('UTC+9 · Токио, Сеул, Якутск');
    expect(timezoneOptionLabel('UTC')).toBe('UTC±0 · UTC, Лондон, Рейкьявик');
  });

  it('accepts curated cities and rejects free text', () => {
    expect(isAppTimezone('UTC')).toBe(true);
    expect(isAppTimezone('Europe/Moscow')).toBe(true);
    expect(isAppTimezone('Europe/Minsk')).toBe(false);
    expect(isAppTimezone('Europe/Istanbul')).toBe(false);
    expect(isAppTimezone('MSK')).toBe(false);
  });

  it('maps same-band cities onto the single curated entry', () => {
    expect(coerceAppTimezone('Europe/Minsk')).toBe('Europe/Moscow');
    expect(coerceAppTimezone('Europe/Istanbul')).toBe('Europe/Moscow');
    expect(coerceAppTimezone('Africa/Nairobi')).toBe('Europe/Moscow');
    expect(coerceAppTimezone('Europe/Paris')).toBe('Europe/Berlin');
    expect(coerceAppTimezone('Europe/Warsaw')).toBe('Europe/Berlin');
    expect(coerceAppTimezone('Europe/London')).toBe('UTC');
    expect(coerceAppTimezone('Asia/Hong_Kong')).toBe('Asia/Shanghai');
    expect(coerceAppTimezone('Asia/Calcutta')).toBe('Asia/Kolkata');
    expect(resolveAppTimezone('MSK', 'Europe/Moscow')).toBe('Europe/Moscow');
    expect(nearestAppTimezone('Europe/Rome')).toBe('Europe/Berlin');
  });
});
