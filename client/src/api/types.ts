export type LessonStatus = 'planned' | 'completed' | 'cancelled' | 'no_show';
export type LessonType = 'solo' | 'group';
export type BalanceKind = 'money' | 'lessons';
export type WeekStartsOn = 'monday' | 'sunday';
export type AcademicUnits = 1 | 2;
export type TaxDisplayCurrency = 'BYN' | 'none';
export type PersonalEventOutline = 'tab' | 'frame' | 'dashed';
export type TelegramNotifyLeadMinutes = 5 | 10 | 15 | 30 | 60;

export interface TelegramNotify {
  enabled: boolean;
  leadMinutes: TelegramNotifyLeadMinutes;
  silent: boolean;
  lessons: boolean;
  personal: boolean;
  /** Empty = all groups when personal is true. */
  personalGroupIds: string[];
}

export interface Tutor {
  id: string;
  email: string;
  name: string;
  initials: string;
  subject: string | null;
  timezone: string;
  academicHourMin: number;
  weekStartsOn: WeekStartsOn;
  defaultReplenishBalanceKind: BalanceKind;
  taxRatePercent: number;
  taxDisplayCurrency: TaxDisplayCurrency;
  /** Calendar weekdays hidden in schedule: Mon=0 … Sun=6. */
  hiddenWeekdays: number[];
  /** Default blocked window start, minutes from midnight (hour-aligned). */
  defaultBlockStartMinutes: number;
  /** Default blocked window end, minutes from midnight (hour-aligned). */
  defaultBlockEndMinutes: number;
  /** Personal schedule card outline in week grid. */
  personalEventOutline: PersonalEventOutline;
  /** Personal event groups counted in the schedule week panel. Empty = lessons only. */
  weekCounterPersonalGroupIds: string[];
  telegramLinked: boolean;
  telegramUsername: string | null;
  telegramNotify: TelegramNotify;
  createdAt: string;
}

export interface DstNotice {
  noticeKey: string;
  transitions: Array<{
    zone: string;
    at: string;
    fromOffsetMin: number;
    toOffsetMin: number;
  }>;
  students: Array<{ id: string; name: string }>;
}

export type PatchTutorBody = {
  timezone?: string;
  academicHourMin?: number;
  weekStartsOn?: WeekStartsOn;
  defaultReplenishBalanceKind?: BalanceKind;
  taxRatePercent?: number;
  taxDisplayCurrency?: TaxDisplayCurrency;
  hiddenWeekdays?: number[];
  defaultBlockStartMinutes?: number;
  defaultBlockEndMinutes?: number;
  personalEventOutline?: PersonalEventOutline;
  weekCounterPersonalGroupIds?: string[];
  telegramNotify?: {
    enabled?: boolean;
    leadMinutes?: TelegramNotifyLeadMinutes;
    silent?: boolean;
    lessons?: boolean;
    personal?: boolean;
    personalGroupIds?: string[];
  };
};

export interface Student {
  id: string;
  tutorId: string;
  name: string;
  initials: string;
  hue: number;
  tz: string;
  meetUrl: string | null;
  rate: number | null;
  currency: string;
  note: string | null;
  isGroup: boolean;
  members: string[];
  balanceKind: BalanceKind;
  prepaid: number;
  debt: number;
  excludeFromTaxes: boolean;
  billingStudentId: string | null;
  openLessonDebt: number;
  telegramLinked: boolean;
  telegramUsername: string | null;
  archivedAt: string | null;
  createdAt: string;
  vacation: StudentVacation | null;
}

export interface StudentVacation {
  id: string;
  startDate: string;
  endDate: string;
}

export interface Vacation {
  id: string;
  studentId: string | null;
  startDate: string;
  endDate: string;
  personalGroupIds: string[];
  notifyAt: string;
  notifiedAt: string | null;
  cancelledAt: string | null;
  removedLessonStarts: string[];
  nextLessonStartUtc: string | null;
}

export interface BillingDebtEntry {
  studentId: string;
  studentName: string;
  openDebt: number;
}

export interface BillingDebtBreakdown {
  payerId: string;
  payerName: string;
  balanceKind: BalanceKind;
  currency: string;
  walletPrepaid: number;
  walletDebt: number;
  entries: BillingDebtEntry[];
}

export type CreateStudentBody = {
  name: string;
  initials?: string;
  hue?: number;
  tz?: string;
  meetUrl?: string | null;
  rate?: number | null;
  currency?: string;
  note?: string | null;
  isGroup?: boolean;
  members?: string[];
  balanceKind?: BalanceKind;
  prepaid?: number;
  debt?: number;
  excludeFromTaxes?: boolean;
  billingStudentId?: string | null;
  telegramUsername?: string | null;
};

export type UpdateStudentBody = Partial<CreateStudentBody> & {
  /** YYYY-MM-DD — дата поступления при пополнении prepaid */
  receivedOn?: string;
  /** Clear Telegram link (user id + username). */
  unlinkTelegram?: true;
};

export type BalanceMovementKind =
  | 'replenish'
  | 'manual'
  | 'lesson_charge'
  | 'lesson_paid'
  | 'lesson_forgive'
  | 'lesson_reverse';

export interface BalanceCorrectionLesson {
  lessonId: string;
  studentId: string;
  studentName: string;
  amount: number;
  startUtc: string;
  effect: 'paid' | 'forgiven';
  closed: boolean;
}

export interface BalanceCorrectionReport {
  requestedNet: number;
  resultNet: number;
  lessons: BalanceCorrectionLesson[];
}

export interface BalanceMovement {
  id: string;
  studentId: string;
  chargedForStudentId: string | null;
  lessonId: string | null;
  occurredAt: string;
  /** YYYY-MM-DD chosen as the day the money arrived. Null for lesson charges. */
  receivedOn: string | null;
  kind: BalanceMovementKind;
  prepaidDelta: number;
  debtDelta: number;
  prepaidAfter: number;
  debtAfter: number;
  balanceKind: BalanceKind;
  parentMovementId: string | null;
  /** Lesson start when the row is tied to a lesson. Absent on older payloads. */
  lessonStartUtc?: string | null;
}

export interface Lesson {
  id: string;
  tutorId: string;
  studentId: string;
  startUtc: string;
  durationMin: number;
  academicUnits: AcademicUnits;
  status: LessonStatus;
  type: LessonType;
  paid: boolean;
  notes: string | null;
  balanceCharged: boolean;
  chargeDebtDelta: number;
  balancePaidApplied: boolean;
  recurringScheduleId: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface RecurringSchedule {
  id: string;
  tutorId: string;
  studentId: string;
  weekdays: number[];
  startMinutes: number;
  durationMin: number;
  academicUnits: AcademicUnits;
  type: LessonType;
  notes: string | null;
  intervalWeeks: number;
  startDate: string;
  endDate: string | null;
  active: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface RecurrenceConfig {
  intervalWeeks: number;
  weekdays: number[];
  endDate: string | null;
}

export interface PersonalEventGroup {
  id: string;
  tutorId: string;
  name: string;
  color: string;
  sortOrder: number;
  defaultDurationMin: number;
  createdAt: string;
  updatedAt: string;
}

export interface PersonalEvent {
  id: string;
  tutorId: string;
  groupId: string;
  title: string;
  startUtc: string;
  durationMin: number;
  notes: string | null;
  recurringPersonalScheduleId: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface RecurringPersonalSchedule {
  id: string;
  tutorId: string;
  groupId: string;
  title: string;
  weekdays: number[];
  startMinutes: number;
  durationMin: number;
  notes: string | null;
  intervalWeeks: number;
  startDate: string;
  endDate: string | null;
  active: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface ScheduleSlotOverride {
  weekday: number;
  startMinutes: number;
  blocked: boolean;
}

export interface TaxReplenishment {
  movementId: string;
  studentId: string;
  studentName: string;
  occurredAt: string;
  replenishmentDate: string;
  balanceKind: BalanceKind;
  sourceAmount: number;
  amount: number;
  currency: string;
  amountByn: number | null;
  /** Official NBRB rate (BYN per `nbrbScale` units of currency). */
  nbrbRate: number | null;
  nbrbScale: number | null;
  conversionError: string | null;
  taxPaid: boolean;
  comment: string;
}

export interface ApiError {
  error: {
    code: string;
    message: string;
    details?: Record<string, unknown>;
  };
}

export type ActivityStatus = 'ok' | 'error';
export type ActivityActor = 'user' | 'system' | 'bot';
export type ActivityAction =
  | 'create'
  | 'update'
  | 'delete'
  | 'move'
  | 'archive'
  | 'restore'
  | 'login'
  | 'other';
export type ActivityEntityType =
  | 'student'
  | 'lesson'
  | 'personal_event'
  | 'settings'
  | 'balance'
  | 'tax'
  | 'schedule'
  | 'auth'
  | 'vacation'
  | 'other';

export interface ActivityLogEntry {
  id: string;
  occurredAt: string;
  status: ActivityStatus;
  actor: ActivityActor;
  action: ActivityAction;
  entityType: ActivityEntityType;
  entityId: string | null;
  entityLabel: string | null;
  studentId: string | null;
  summary: string;
  details: Record<string, unknown>;
  errorCode: string | null;
  errorMessage: string | null;
  httpMethod: string | null;
  httpPath: string | null;
  httpStatus: number | null;
}

export interface ActivityLogPage {
  items: ActivityLogEntry[];
  total: number;
}

export interface ActivityLogRelated {
  items: ActivityLogEntry[];
}
