import { atom } from 'jotai';
import type { BalanceKind, Vacation } from '../api/types';
import type { PersonalEventGroup, RecurringPersonalSchedule, RecurringSchedule } from '../api/types';
import type { LessonDraft, PersonalEventDraft, ViewLesson, ViewPersonalEvent, ViewStudent } from '../utils/schedule';

export const studentsAtom = atom<ViewStudent[]>([]);
export const vacationsAtom = atom<Vacation[]>([]);
export const lessonsAtom = atom<ViewLesson[]>([]);
export const personalEventsAtom = atom<ViewPersonalEvent[]>([]);
/** Distinct personal-event titles by group, most recently used first. */
export const personalEventTitlesAtom = atom<Record<string, string[]>>({});
export const personalEventGroupsAtom = atom<PersonalEventGroup[]>([]);
export const scheduleSlotOverridesAtom = atom<import('../api/types').ScheduleSlotOverride[]>([]);
export const recurringSchedulesAtom = atom<RecurringSchedule[]>([]);
export const recurringPersonalSchedulesAtom = atom<RecurringPersonalSchedule[]>([]);
/** UTC midnight of the week-start calendar date (date-only). */
export const weekStartAtom = atom<Date>(new Date());
export const scheduleLoadingAtom = atom(false);
export const scheduleLoadErrorAtom = atom<string | null>(null);
export const selectedLessonIdAtom = atom<string | null>(null);
export const lessonDraftAtom = atom<LessonDraft | null>(null);
export const personalEventDraftAtom = atom<PersonalEventDraft | null>(null);
export const selectedPersonalEventIdAtom = atom<string | null>(null);
export type ScheduleVariant = 'week' | 'timeline' | 'agenda';
/** `null` = viewport default (timeline on phone, week on desktop). */
export const scheduleVariantAtom = atom<ScheduleVariant | null>(null);
export const activeDayAtom = atom(0);
export const selectedStudentIdAtom = atom<string | null>(null);
export const studentDrawerModeAtom = atom<'create' | 'edit' | null>(null);
/** Student id when the balance replenish dialog is open. */
export const balanceReplenishStudentIdAtom = atom<string | null>(null);
/** Student id when the balance correction dialog is open. */
export const balanceCorrectionStudentIdAtom = atom<string | null>(null);
/** Increment to refetch lesson lists after balance top-up. */
export const studentLessonsBumpAtom = atom(0);
/** Как показывать баланс в списке: деньги (основа) или уроки (из денег). */
export const studentsBalanceDisplayAtom = atom<BalanceKind>('money');

export type DstNoticePayload = {
  noticeKey: string;
  transitions: Array<{
    zone: string;
    at: string;
    fromOffsetMin: number;
    toOffsetMin: number;
  }>;
  students: Array<{ id: string; name: string }>;
};

/** Unread DST in-app notice for the schedule dialog; null = none / dismissed for session. */
export const dstNoticeAtom = atom<DstNoticePayload | null>(null);
export const dstNoticeOpenAtom = atom(false);
