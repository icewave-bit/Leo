import type { BalanceMovement, BalanceMovementKind, WeekStartsOn } from '../api/types';
import { addDaysToDateOnly, fmtDateParts } from './dateKey';
import type { PaymentsPeriod } from '../atoms/payments';
import { balanceDeltaAsLessons, balanceDeltaAsMoney } from './balanceConvert';
import { fmtBalanceAmount, fmtBalanceNet, fmtLessonWhen } from './format';
import { wallClockToUtc, type ViewStudent } from './schedule';

export const MOVEMENT_LABELS: Record<BalanceMovementKind, string> = {
  replenish: 'Пополнение',
  manual: 'Корректировка',
  lesson_charge: 'Списание за урок',
  lesson_paid: 'Оплата урока',
  lesson_forgive: 'Долг аннулирован',
  lesson_reverse: 'Отмена списания',
};

export function periodRange(
  period: PaymentsPeriod,
  timezone: string,
  custom?: { from: string; to: string },
  now: Date = new Date(),
  weekStartsOn: WeekStartsOn = 'monday',
): { from: string; to: string; label: string } {
  if (period === 'custom') {
    const fromKey = custom?.from ?? '';
    const toKey = custom?.to ?? '';
    if (!fromKey || !toKey) {
      const defaults = defaultCustomPeriod(timezone, now);
      return periodRange('custom', timezone, defaults, now, weekStartsOn);
    }
    let fromParts = parseDateKey(fromKey);
    let toParts = parseDateKey(toKey);
    if (dateKeyCompare(fromKey, toKey) > 0) {
      [fromParts, toParts] = [toParts, fromParts];
    }
    const fromKeyNorm = dateKeyFromParts(fromParts);
    const toKeyNorm = dateKeyFromParts(toParts);
    return span(
      fromKeyNorm,
      addDaysToDateOnly(toKeyNorm, 1),
      timezone,
      fmtDateRangeLabel(fromParts, toParts, weekStartsOn),
    );
  }

  if (period === 'all') {
    return span('1970-01-01', '2100-01-01', timezone, 'Всё время');
  }

  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: timezone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(now);
  const y = Number(parts.find((p) => p.type === 'year')?.value);
  const m = Number(parts.find((p) => p.type === 'month')?.value);
  const d = Number(parts.find((p) => p.type === 'day')?.value);

  const todayKey = dateKeyFromParts({ y, m, d });
  let fromKey: string;
  let toKey: string;
  let label: string;

  if (period === 'week') {
    fromKey = addDaysToDateOnly(todayKey, -6);
    toKey = addDaysToDateOnly(todayKey, 1);
    label = '7 дней';
  } else if (period === 'month') {
    fromKey = `${y}-${String(m).padStart(2, '0')}-01`;
    const next = shiftMonth(y, m, 1);
    toKey = `${next.y}-${String(next.m).padStart(2, '0')}-01`;
    label = new Intl.DateTimeFormat('ru-RU', {
      timeZone: timezone,
      month: 'long',
      year: 'numeric',
    }).format(now);
    label = label.replace(/^./, (c) => c.toUpperCase());
  } else {
    const start = shiftMonth(y, m, -2);
    fromKey = `${start.y}-${String(start.m).padStart(2, '0')}-01`;
    const next = shiftMonth(y, m, 1);
    toKey = `${next.y}-${String(next.m).padStart(2, '0')}-01`;
    label = '3 месяца';
  }

  return span(fromKey, toKey, timezone, label);
}

function span(
  fromKey: string,
  toKeyExclusive: string,
  timezone: string,
  label: string,
): { from: string; to: string; label: string } {
  return {
    from: zonedMidnight(fromKey, timezone).toISOString(),
    to: zonedMidnight(toKeyExclusive, timezone).toISOString(),
    label,
  };
}

function dateKeyFromParts(parts: { y: number; m: number; d: number }): string {
  return `${parts.y}-${String(parts.m).padStart(2, '0')}-${String(parts.d).padStart(2, '0')}`;
}

function shiftMonth(year: number, month: number, delta: number): { y: number; m: number } {
  const d = new Date(Date.UTC(year, month - 1 + delta, 1));
  return { y: d.getUTCFullYear(), m: d.getUTCMonth() + 1 };
}

function zonedMidnight(dateKey: string, timezone: string): Date {
  const { y, m, d } = parseDateKey(dateKey);
  return wallClockToUtc(y, m, d, 0, 0, timezone);
}

function parseDateKey(key: string): { y: number; m: number; d: number } {
  const [y, m, d] = key.split('-').map(Number);
  return { y, m, d };
}

function dateKeyCompare(a: string, b: string): number {
  return a.localeCompare(b);
}

function fmtDateRangeLabel(
  from: { y: number; m: number; d: number },
  to: { y: number; m: number; d: number },
  weekStartsOn: WeekStartsOn,
): string {
  const a = fmtDateParts(from.y, from.m, from.d, weekStartsOn);
  const b = fmtDateParts(to.y, to.m, to.d, weekStartsOn);
  if (from.y === to.y && from.m === to.m && from.d === to.d) return a;
  return `${a} – ${b}`;
}

/** Receipt day when the tutor picked one; otherwise the click time in the tutor timezone. */
export function movementWhenLabel(
  movement: Pick<BalanceMovement, 'occurredAt' | 'receivedOn'>,
  timezone: string,
): string {
  const day = movement.receivedOn?.slice(0, 10);
  if (day && /^\d{4}-\d{2}-\d{2}$/.test(day)) {
    const [y, m, d] = day.split('-').map(Number);
    return new Intl.DateTimeFormat('ru-RU', {
      timeZone: 'UTC',
      day: 'numeric',
      month: 'short',
      year: 'numeric',
    }).format(new Date(Date.UTC(y!, (m ?? 1) - 1, d ?? 1, 12)));
  }
  return fmtLessonWhen(movement.occurredAt, timezone);
}

export function dateKeyInTimezone(timezone: string, date: Date = new Date()): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: timezone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(date);
}

export function defaultCustomPeriod(
  timezone: string,
  now: Date = new Date(),
): { from: string; to: string } {
  const to = dateKeyInTimezone(timezone, now);
  const parts = parseDateKey(to);
  const from = `${parts.y}-${String(parts.m).padStart(2, '0')}-01`;
  return { from, to };
}

export const MOVEMENT_TONE: Record<
  BalanceMovementKind,
  'credit' | 'debt' | 'neutral' | 'manual'
> = {
  replenish: 'credit',
  lesson_paid: 'credit',
  lesson_forgive: 'neutral',
  lesson_charge: 'debt',
  lesson_reverse: 'neutral',
  manual: 'manual',
};

export function netBalance(prepaid: number, debt: number): number {
  return prepaid - debt;
}

/** Unit stored on the movement (fallback: student’s current kind). */
export function movementUnitKind(
  m: BalanceMovement,
  student?: ViewStudent,
): ViewStudent['balanceKind'] {
  return m.balanceKind ?? student?.balanceKind ?? 'money';
}

export function movementsHaveMixedUnits(
  movements: BalanceMovement[],
  student?: ViewStudent,
): boolean {
  if (movements.length === 0) return false;
  const kinds = new Set(movements.map((m) => movementUnitKind(m, student)));
  return kinds.size > 1;
}

export function replenishLessonsDelta(
  m: BalanceMovement,
  student: ViewStudent | undefined,
): number | null {
  if (m.kind !== 'replenish') return null;
  return balanceDeltaAsLessons(
    m.prepaidDelta,
    movementUnitKind(m, student),
    student?.rate ?? null,
  );
}

export function movementDeltaAsMoney(
  amount: number,
  m: BalanceMovement,
  student: ViewStudent | undefined,
): number | null {
  return balanceDeltaAsMoney(amount, movementUnitKind(m, student), student?.rate ?? null);
}

export interface JournalAllocation {
  id: string;
  title: string;
  amountLabel: string;
  chargedForName: string | null;
}

export interface JournalRow extends BalanceMovement {
  studentName: string;
  chargedForName: string | null;
  balanceKind: ViewStudent['balanceKind'];
  currency: string;
  title: string;
  amountLabel: string;
  netLabel: string;
  whenLabel: string;
  tone: 'credit' | 'debt' | 'neutral' | 'manual';
  allocations?: JournalAllocation[];
  isCompoundReplenish?: boolean;
}

/** Top-level journal movements (children of a settle are nested under the parent). */
export function mainTimelineMovements(movements: BalanceMovement[]): BalanceMovement[] {
  return movements.filter((m) => m.parentMovementId == null);
}

function fmtDelta(n: number, kind: ViewStudent['balanceKind'], currency: string): string {
  if (Math.abs(n) < 1e-9) return '—';
  const sign = n > 0 ? '+' : '−';
  return sign + fmtBalanceAmount(Math.abs(n), kind, currency);
}

function movementTitle(
  m: BalanceMovement,
  students: Map<string, ViewStudent>,
): { title: string; chargedForName: string | null } {
  const chargedFor = m.chargedForStudentId
    ? students.get(m.chargedForStudentId)
    : undefined;
  const baseTitle =
    m.kind === 'lesson_paid' && m.debtDelta > 0
      ? 'Отмена оплаты'
      : MOVEMENT_LABELS[m.kind];
  return {
    title: chargedFor != null ? `${baseTitle} · ${chargedFor.name}` : baseTitle,
    chargedForName: chargedFor?.name ?? null,
  };
}

function allocationAmountLabel(
  m: BalanceMovement,
  students: Map<string, ViewStudent>,
): string {
  const st = students.get(m.studentId);
  const unitKind = movementUnitKind(m, st);
  const currency = st?.currency ?? 'EUR';
  const amount = Math.abs(m.debtDelta) > 1e-9 ? Math.abs(m.debtDelta) : Math.abs(m.prepaidDelta);
  return fmtBalanceAmount(amount, unitKind, currency);
}

export function enrichMovements(
  movements: BalanceMovement[],
  students: Map<string, ViewStudent>,
  timezone: string,
): JournalRow[] {
  return movements.map((m) => {
    const st = students.get(m.studentId);
    const unitKind = movementUnitKind(m, st);
    const currency = st?.currency ?? 'EUR';
    const { title, chargedForName } = movementTitle(m, students);
    const amount = m.prepaidDelta - m.debtDelta;
    return {
      ...m,
      studentName: st?.name ?? 'Ученик',
      chargedForName,
      balanceKind: unitKind,
      currency,
      title,
      amountLabel: fmtDelta(amount, unitKind, currency),
      netLabel: fmtBalanceNet(m.prepaidAfter, m.debtAfter, unitKind, currency),
      whenLabel: movementWhenLabel(m, timezone),
      tone:
        m.kind === 'lesson_paid' && m.debtDelta > 0
          ? 'neutral'
          : MOVEMENT_TONE[m.kind],
    };
  });
}

/** Nest settle children under their parent; exclude children from the main timeline. */
export function groupJournalMovements(
  rows: JournalRow[],
  allMovements: BalanceMovement[],
  students: Map<string, ViewStudent>,
  timezone = 'UTC',
): JournalRow[] {
  const childrenByParent = new Map<string, BalanceMovement[]>();
  for (const m of allMovements) {
    if (m.parentMovementId == null) continue;
    const list = childrenByParent.get(m.parentMovementId) ?? [];
    list.push(m);
    childrenByParent.set(m.parentMovementId, list);
  }

  return rows.map((row) => {
    const children = childrenByParent.get(row.id);
    if (!children || children.length === 0) return row;

    const allocations: JournalAllocation[] = [...children]
      .sort((a, b) =>
        (a.lessonStartUtc ?? a.occurredAt).localeCompare(b.lessonStartUtc ?? b.occurredAt),
      )
      .map((child) => {
        const { title, chargedForName } = movementTitle(child, students);
        const whenLabel = child.lessonStartUtc
          ? movementWhenLabel({ occurredAt: child.lessonStartUtc, receivedOn: null }, timezone)
          : movementWhenLabel(child, timezone);
        const when = row.kind === 'manual' ? ` · ${whenLabel}` : '';
        return {
          id: child.id,
          title: `${title}${when}`,
          amountLabel: allocationAmountLabel(child, students),
          chargedForName,
        };
      });

    const isCompoundReplenish = row.kind === 'replenish';
    const paidFromCorrection = children.some((child) => child.kind === 'lesson_paid');
    if (row.kind === 'manual' && paidFromCorrection && row.prepaidDelta > 1e-9) {
      allocations.push({
        id: `${row.id}:remainder`,
        title: 'Остаток на балансе',
        amountLabel: fmtBalanceAmount(row.prepaidDelta, row.balanceKind, row.currency),
        chargedForName: null,
      });
    }
    if (isCompoundReplenish) {
      const allocated = children.reduce(
        (sum, c) => sum + (Math.abs(c.debtDelta) > 1e-9 ? Math.abs(c.debtDelta) : Math.abs(c.prepaidDelta)),
        0,
      );
      const remainder = row.prepaidDelta - allocated;
      if (remainder > 1e-9) {
        allocations.push({
          id: `${row.id}:remainder`,
          title: 'Остаток на балансе',
          amountLabel: fmtBalanceAmount(remainder, row.balanceKind, row.currency),
          chargedForName: null,
        });
      }
    }

    return {
      ...row,
      title: isCompoundReplenish ? 'Пополнение — Списание' : row.title,
      isCompoundReplenish,
      allocations,
      tone: isCompoundReplenish ? 'credit' : row.tone,
    };
  });
}

export function buildJournalRows(
  movements: BalanceMovement[],
  students: Map<string, ViewStudent>,
  timezone: string,
): JournalRow[] {
  const main = mainTimelineMovements(movements);
  const enriched = enrichMovements(main, students, timezone);
  return groupJournalMovements(enriched, movements, students, timezone);
}

/** Balance after the operation (snapshot from DB, in that row’s units). */
export function attachRunningBalance(
  rows: JournalRow[],
): Array<JournalRow & { runningNet: string }> {
  return rows.map((r) => ({
    ...r,
    runningNet: r.netLabel,
  }));
}

export interface PeriodSummary {
  paid: string;
  paidPositive: boolean;
  charged: string;
}

export function periodSummary(
  movements: BalanceMovement[],
  student: ViewStudent | undefined,
): PeriodSummary | null {
  const main = mainTimelineMovements(movements);
  if (!student || main.length === 0) return null;
  if (movementsHaveMixedUnits(main, student)) return null;

  const unitKind = movementUnitKind(main[0]!, student);
  const currency = student.currency;

  let paidAmount = 0;
  let chargedAmount = 0;

  for (const m of main) {
    if (m.kind === 'replenish') {
      paidAmount += m.prepaidDelta;
    } else if (m.kind === 'lesson_paid') {
      paidAmount += -m.debtDelta;
    } else if (m.kind === 'lesson_charge') {
      chargedAmount += m.debtDelta - m.prepaidDelta;
    } else if (m.kind === 'lesson_reverse') {
      chargedAmount -= m.prepaidDelta - m.debtDelta;
    }
  }

  const paid =
    Math.abs(paidAmount) < 1e-9
      ? fmtBalanceAmount(0, unitKind, currency)
      : (paidAmount > 0 ? '+' : '−') + fmtBalanceAmount(Math.abs(paidAmount), unitKind, currency);

  const charged =
    Math.abs(chargedAmount) < 1e-9
      ? fmtBalanceAmount(0, unitKind, currency)
      : (chargedAmount < 0 ? '−' : '') + fmtBalanceAmount(Math.abs(chargedAmount), unitKind, currency);

  return {
    paid,
    paidPositive: paidAmount > 1e-9,
    charged,
  };
}
