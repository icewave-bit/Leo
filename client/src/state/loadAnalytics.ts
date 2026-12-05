import type { Getter, Setter } from 'jotai';
import { api } from '../api/client';
import { tutorAtom, tutorTimezoneAtom } from '../atoms/auth';
import {
  analyticsCustomFromAtom,
  analyticsCustomToAtom,
  analyticsErrorAtom,
  analyticsLessonsAtom,
  analyticsLoadingAtom,
  analyticsMovementsAtom,
  analyticsPeriodAtom,
  analyticsStudentIdAtom,
} from '../atoms/analytics';
import { periodRange } from '../utils/paymentJournal';

export async function loadAnalytics(get: Getter, set: Setter): Promise<void> {
  const tutor = get(tutorAtom);
  if (!tutor) return;

  const period = get(analyticsPeriodAtom);
  const studentId = get(analyticsStudentIdAtom);
  const customFrom = get(analyticsCustomFromAtom);
  const customTo = get(analyticsCustomToAtom);
  const range = periodRange(
    period,
    get(tutorTimezoneAtom),
    { from: customFrom, to: customTo },
    new Date(),
    tutor.weekStartsOn,
  );

  set(analyticsLoadingAtom, true);
  set(analyticsErrorAtom, null);
  try {
    const sid = studentId ?? undefined;
    const [lessons, movements] = await Promise.all([
      api.lessons(range.from, range.to, sid),
      api.balanceMovements(range.from, range.to, sid),
    ]);
    set(analyticsLessonsAtom, lessons);
    set(analyticsMovementsAtom, movements);
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Не удалось загрузить аналитику';
    set(analyticsErrorAtom, message);
    set(analyticsLessonsAtom, []);
    set(analyticsMovementsAtom, []);
  } finally {
    set(analyticsLoadingAtom, false);
  }
}
