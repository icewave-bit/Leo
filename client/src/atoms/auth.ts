import { atom } from 'jotai';
import type { Tutor } from '../api/types';
import { coerceAppTimezone } from '../utils/timezones';

export const tutorAtom = atom<Tutor | null>(null);
export const authLoadingAtom = atom(true);

/** Catalog timezone that defines the tutor's calendar days, months and wall-clock times. */
export const tutorTimezoneAtom = atom((get) =>
  coerceAppTimezone(
    get(tutorAtom)?.timezone ?? Intl.DateTimeFormat().resolvedOptions().timeZone,
  ),
);
