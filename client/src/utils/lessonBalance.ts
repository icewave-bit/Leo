import type { AcademicUnits } from '../api/types';
import { lessonPrice } from './academicHour';
import { fmtMoney } from './format';

export function lessonEndUtcIso(startUtc: string, durationMin: number): Date {
  return new Date(new Date(startUtc).getTime() + durationMin * 60_000);
}

export function isLessonPast(
  startUtc: string,
  durationMin: number,
  now: Date = new Date(),
): boolean {
  return now.getTime() >= lessonEndUtcIso(startUtc, durationMin).getTime();
}

/** Charge in money: the attendee's rate times academic hours. */
export function walletChargeAmount(
  lessonRate: number | null,
  academicUnits: AcademicUnits,
): number | null {
  if (lessonRate == null || lessonRate <= 0) return null;
  return lessonPrice(lessonRate, academicUnits);
}

export function formatWalletChargeSummary(
  lessonRate: number | null,
  academicUnits: AcademicUnits,
  currency: string,
): string | null {
  const amount = walletChargeAmount(lessonRate, academicUnits);
  if (amount == null) return null;
  return fmtMoney(amount, currency);
}
