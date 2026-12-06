import type { PoolClient } from 'pg';
import { recordLessonStatusActivity } from './activityLog.js';
import { resolveBillingStudentId, listBillingDependentIds } from './billingStudent.js';
import { recordBalanceMovement } from './balanceMovements.js';
import { getPool } from './db.js';
import { topUpRecurringSchedules } from './recurringSchedule.js';
import type { AcademicUnits, LessonStatus } from './types.js';
import type { LessonRow, StudentRow } from './mappers.js';

export function lessonEndUtc(startUtc: Date, durationMin: number): Date {
  return new Date(startUtc.getTime() + durationMin * 60_000);
}

export function isLessonEnded(
  startUtc: Date,
  durationMin: number,
  now: Date = new Date(),
): boolean {
  return now.getTime() >= lessonEndUtc(startUtc, durationMin).getTime();
}

/** Charge in money: the attendee's rate times academic hours. */
export function computeWalletChargeAmount(
  lessonRate: number | null,
  academicUnits: AcademicUnits,
): number | null {
  if (lessonRate == null || lessonRate <= 0) return null;
  return lessonRate * academicUnits;
}

type LessonBalanceRow = Pick<
  LessonRow,
  | 'id'
  | 'student_id'
  | 'start_utc'
  | 'duration_min'
  | 'academic_units'
  | 'status'
  | 'paid'
  | 'balance_charged'
  | 'balance_paid_applied'
  | 'charge_prepaid_delta'
  | 'charge_debt_delta'
>;

async function reloadLessonBalanceRow(
  client: PoolClient,
  lessonId: string,
): Promise<LessonBalanceRow> {
  const result = await client.query<LessonBalanceRow>(
    `SELECT id, student_id, start_utc, duration_min, academic_units, status, paid,
            balance_charged, balance_paid_applied,
            charge_prepaid_delta, charge_debt_delta
     FROM lessons WHERE id = $1`,
    [lessonId],
  );
  const row = result.rows[0];
  if (!row) throw new Error('Lesson not found');
  return row;
}

type StudentBalanceRow = Pick<
  StudentRow,
  'id' | 'balance_kind' | 'prepaid' | 'debt' | 'rate' | 'is_group' | 'billing_student_id'
>;

async function loadStudent(client: PoolClient, studentId: string): Promise<StudentBalanceRow> {
  const result = await client.query<StudentBalanceRow>(
    `SELECT id, balance_kind, prepaid, debt, rate, is_group, billing_student_id
     FROM students WHERE id = $1 FOR UPDATE`,
    [studentId],
  );
  const row = result.rows[0];
  if (!row) throw new Error('Student not found');
  return row;
}

async function loadPayerForLessonStudent(
  client: PoolClient,
  lessonStudent: StudentBalanceRow,
): Promise<{ payerId: string; payer: StudentBalanceRow }> {
  const payerId = await resolveBillingStudentId(client, lessonStudent.id);
  if (payerId === lessonStudent.id) {
    return { payerId, payer: lessonStudent };
  }
  const payer = await loadStudent(client, payerId);
  return { payerId, payer };
}

async function setLessonPaidFlag(
  client: PoolClient,
  lessonId: string,
  paid: boolean,
): Promise<void> {
  await client.query(
    `UPDATE lessons SET paid = $1, updated_at = now() WHERE id = $2`,
    [paid, lessonId],
  );
}

export function lessonOpenDebtAmount(lesson: LessonBalanceRow): number {
  if (!lesson.balance_charged || lesson.balance_paid_applied) return 0;
  return Number(lesson.charge_debt_delta);
}

export async function applyLessonBalanceCharge(
  client: PoolClient,
  lesson: LessonBalanceRow,
  student: StudentBalanceRow,
): Promise<void> {
  if (lesson.balance_charged || student.is_group) return;

  const { payerId, payer } = await loadPayerForLessonStudent(client, student);

  const chargeAmount = computeWalletChargeAmount(
    student.rate !== null ? Number(student.rate) : null,
    lesson.academic_units,
  );
  if (chargeAmount == null || chargeAmount <= 0) return;

  const prepaid = Number(payer.prepaid);
  const fromPrepaid = Math.min(prepaid, chargeAmount);
  const toDebt = chargeAmount - fromPrepaid;

  await client.query(
    `UPDATE students SET prepaid = prepaid - $1, debt = debt + $2 WHERE id = $3`,
    [fromPrepaid, toDebt, payerId],
  );
  await client.query(
    `UPDATE lessons
     SET balance_charged = true,
         charge_prepaid_delta = $1,
         charge_debt_delta = $2,
         updated_at = now()
     WHERE id = $3`,
    [fromPrepaid, toDebt, lesson.id],
  );

  await recordBalanceMovement(client, {
    studentId: payerId,
    chargedForStudentId: payerId !== student.id ? student.id : null,
    lessonId: lesson.id,
    occurredAt: lesson.start_utc,
    kind: 'lesson_charge',
    prepaidDelta: -fromPrepaid,
    debtDelta: toDebt,
  });
}

/** Settles only the debt portion of a lesson charge (real money received). */
export async function applyLessonBalancePayment(
  client: PoolClient,
  lesson: LessonBalanceRow,
  opts?: { parentMovementId?: string; burnPrepaid?: boolean },
): Promise<void> {
  if (!lesson.balance_charged || lesson.balance_paid_applied) return;

  const toDebt = Number(lesson.charge_debt_delta);
  if (toDebt <= 0) return;

  const payerId = await resolveBillingStudentId(client, lesson.student_id);
  const burnPrepaid = opts?.burnPrepaid === true;

  if (burnPrepaid) {
    await client.query(
      `UPDATE students
       SET debt = GREATEST(0, debt - $1), prepaid = prepaid - $1
       WHERE id = $2`,
      [toDebt, payerId],
    );
  } else {
    await client.query(
      `UPDATE students SET debt = GREATEST(0, debt - $1) WHERE id = $2`,
      [toDebt, payerId],
    );
  }
  await client.query(
    `UPDATE lessons
     SET balance_paid_applied = true,
         updated_at = now()
     WHERE id = $1`,
    [lesson.id],
  );

  await recordBalanceMovement(client, {
    studentId: payerId,
    chargedForStudentId: payerId !== lesson.student_id ? lesson.student_id : null,
    lessonId: lesson.id,
    kind: 'lesson_paid',
    prepaidDelta: burnPrepaid ? -toDebt : 0,
    debtDelta: -toDebt,
    parentMovementId: opts?.parentMovementId ?? null,
  });
}

export async function reverseLessonBalancePayment(
  client: PoolClient,
  lesson: LessonBalanceRow,
): Promise<void> {
  if (!lesson.balance_paid_applied) return;

  const toDebt = Number(lesson.charge_debt_delta);
  if (toDebt <= 0) return;

  const payerId = await resolveBillingStudentId(client, lesson.student_id);

  await client.query(
    `UPDATE students SET debt = debt + $1 WHERE id = $2`,
    [toDebt, payerId],
  );
  await client.query(
    `UPDATE lessons
     SET balance_paid_applied = false,
         updated_at = now()
     WHERE id = $1`,
    [lesson.id],
  );

  await recordBalanceMovement(client, {
    studentId: payerId,
    chargedForStudentId: payerId !== lesson.student_id ? lesson.student_id : null,
    lessonId: lesson.id,
    kind: 'lesson_paid',
    prepaidDelta: 0,
    debtDelta: toDebt,
  });
}

export async function reverseLessonBalanceCharge(
  client: PoolClient,
  lesson: LessonBalanceRow,
): Promise<void> {
  if (!lesson.balance_charged) return;

  await reverseLessonBalancePayment(client, lesson);

  const fromPrepaid = Number(lesson.charge_prepaid_delta);
  const toDebt = Number(lesson.charge_debt_delta);

  const payerId = await resolveBillingStudentId(client, lesson.student_id);

  await client.query(
    `UPDATE students SET prepaid = prepaid + $1, debt = GREATEST(0, debt - $2) WHERE id = $3`,
    [fromPrepaid, toDebt, payerId],
  );
  await client.query(
    `UPDATE lessons
     SET balance_charged = false,
         charge_prepaid_delta = 0,
         charge_debt_delta = 0,
         updated_at = now()
     WHERE id = $1`,
    [lesson.id],
  );

  await recordBalanceMovement(client, {
    studentId: payerId,
    chargedForStudentId: payerId !== lesson.student_id ? lesson.student_id : null,
    lessonId: lesson.id,
    kind: 'lesson_reverse',
    prepaidDelta: fromPrepaid,
    debtDelta: -toDebt,
  });
}

async function syncPaidAfterCompletedCharge(
  client: PoolClient,
  lessonId: string,
  requestPaid: boolean,
): Promise<void> {
  const lesson = await reloadLessonBalanceRow(client, lessonId);
  const openDebt = lessonOpenDebtAmount(lesson);

  if (openDebt === 0 && lesson.balance_charged) {
    await setLessonPaidFlag(client, lessonId, true);
    return;
  }

  if (requestPaid) {
    await applyLessonBalancePayment(client, lesson);
    await setLessonPaidFlag(client, lessonId, true);
    return;
  }

  await setLessonPaidFlag(client, lessonId, false);
}

export async function syncLessonBalanceForStatus(
  client: PoolClient,
  lesson: LessonBalanceRow,
  previousStatus: LessonStatus,
  nextStatus: LessonStatus,
  requestPaid: boolean,
): Promise<void> {
  if (nextStatus === 'completed') {
    const student = await loadStudent(client, lesson.student_id);
    await applyLessonBalanceCharge(client, lesson, student);
    await syncPaidAfterCompletedCharge(client, lesson.id, requestPaid);
    return;
  }

  if (previousStatus === 'completed' && lesson.balance_charged) {
    await reverseLessonBalanceCharge(client, lesson);
    await setLessonPaidFlag(client, lesson.id, false);
  }
}

export async function syncLessonBalanceForPaid(
  client: PoolClient,
  lesson: LessonBalanceRow,
  nextPaid: boolean,
): Promise<void> {
  const status = lesson.status;

  if (status === 'completed') {
    if (nextPaid) {
      const fresh = await reloadLessonBalanceRow(client, lesson.id);
      await applyLessonBalancePayment(client, fresh);
      await setLessonPaidFlag(client, lesson.id, true);
    } else {
      await reverseLessonBalancePayment(client, lesson);
      await setLessonPaidFlag(client, lesson.id, false);
    }
    return;
  }

  if (status === 'cancelled' || status === 'no_show') {
    if (nextPaid) {
      const student = await loadStudent(client, lesson.student_id);
      await applyLessonBalanceCharge(client, lesson, student);
      const charged = await reloadLessonBalanceRow(client, lesson.id);
      if (lessonOpenDebtAmount(charged) > 0) {
        await setLessonPaidFlag(client, lesson.id, true);
      } else if (charged.balance_charged) {
        await setLessonPaidFlag(client, lesson.id, true);
      } else {
        await setLessonPaidFlag(client, lesson.id, true);
      }
    } else {
      if (lesson.balance_charged) {
        await reverseLessonBalanceCharge(client, lesson);
      }
      await setLessonPaidFlag(client, lesson.id, false);
    }
  }
}

const LESSON_BALANCE_SELECT = `id, student_id, start_utc, duration_min, academic_units, status, paid,
            balance_charged, balance_paid_applied,
            charge_prepaid_delta, charge_debt_delta`;

function moneyCents(n: number): number {
  return Math.round(n * 100) / 100;
}

async function listOpenFamilyLessonDebts(
  client: PoolClient,
  payerId: string,
): Promise<LessonBalanceRow[]> {
  const dependentIds = await listBillingDependentIds(client, payerId);
  const familyIds = [payerId, ...dependentIds];
  const result = await client.query<LessonBalanceRow>(
    `SELECT ${LESSON_BALANCE_SELECT}
     FROM lessons
     WHERE student_id = ANY($1::uuid[])
       AND balance_charged = true
       AND balance_paid_applied = false
       AND charge_debt_delta > 0
     ORDER BY start_utc ASC`,
    [familyIds],
  );
  return result.rows;
}

/** Use payer prepaid to close family lesson debts, then wallet debt (FIFO). */
export async function settleFamilyDebtsFromPrepaid(
  client: PoolClient,
  payerId: string,
  maxCredit?: number,
  parentMovementId?: string | null,
  options?: { payWalletDebt?: boolean },
): Promise<LessonBalanceRow[]> {
  const settled: LessonBalanceRow[] = [];
  const payer = await loadStudent(client, payerId);
  const prepaid = Number(payer.prepaid);
  // maxCredit is a net increase and may come from writing down debt, not from
  // new prepaid. Only the prepaid column can be spent.
  let credit = Math.min(maxCredit ?? prepaid, prepaid);
  if (credit <= 0) return settled;

  const openLessons = await listOpenFamilyLessonDebts(client, payerId);

  const paymentOpts = {
    burnPrepaid: true as const,
    ...(parentMovementId ? { parentMovementId } : {}),
  };

  for (const row of openLessons) {
    const need = Number(row.charge_debt_delta);
    if (credit < need) break;

    await applyLessonBalancePayment(client, row, paymentOpts);
    await setLessonPaidFlag(client, row.id, true);
    credit -= need;
    settled.push(row);
  }

  if (credit <= 0 || options?.payWalletDebt === false) return settled;

  // Only burn leftover prepaid against wallet debt when no open lesson debts remain.
  const stillOpen = await listOpenFamilyLessonDebts(client, payerId);
  if (stillOpen.length > 0) return settled;

  const payerReload = await loadStudent(client, payerId);
  const walletDebt = Number(payerReload.debt);
  const remainingPrepaid = Number(payerReload.prepaid);
  const paydown = Math.min(credit, walletDebt, remainingPrepaid);
  if (paydown <= 0) return settled;

  await client.query(
    `UPDATE students SET debt = debt - $1, prepaid = prepaid - $1 WHERE id = $2`,
    [paydown, payerId],
  );
  return settled;
}

/** After balance top-up, mark oldest completed lessons with open debt as paid. */
export async function settleLessonsFromBalanceTopUp(
  client: PoolClient,
  studentId: string,
  prepaidBefore: number,
  debtBefore: number,
  prepaidAfter: number,
  debtAfter: number,
  parentMovementId?: string | null,
): Promise<LessonBalanceRow[]> {
  const netBefore = prepaidBefore - debtBefore;
  const netAfter = prepaidAfter - debtAfter;
  const credit = netAfter - netBefore;
  if (credit <= 0) return [];
  return settleFamilyDebtsFromPrepaid(client, studentId, credit, parentMovementId);
}

export interface CorrectionLessonEffect {
  lessonId: string;
  studentId: string;
  amount: number;
  startUtc: string;
  effect: 'paid' | 'forgiven';
  /** The lesson is now marked paid. A partial forgive leaves it unpaid. */
  closed: boolean;
}

/**
 * A correction already wrote the wallet. New prepaid pays oldest lesson debts
 * the same way a top-up does. Any lesson debt still above the wallet is forgiven:
 * the charge is cleared, so a later paid toggle is not cash and cannot restore it.
 */
export async function reconcileLessonsAfterBalanceCorrection(
  client: PoolClient,
  payerId: string,
  prepaidBefore: number,
  prepaidAfter: number,
  parentMovementId?: string | null,
): Promise<{ settled: LessonBalanceRow[]; effects: CorrectionLessonEffect[] }> {
  const cash = Math.max(0, prepaidAfter - prepaidBefore);
  const settled =
    cash > 0
      ? await settleFamilyDebtsFromPrepaid(client, payerId, cash, parentMovementId, {
          payWalletDebt: false,
        })
      : [];
  const forgiven = await forgiveOpenLessonDebtAboveWallet(client, payerId, parentMovementId);
  return {
    settled,
    effects: [
      ...settled.map((lesson) => ({
        lessonId: lesson.id,
        studentId: lesson.student_id,
        amount: Number(lesson.charge_debt_delta),
        startUtc: lesson.start_utc.toISOString(),
        effect: 'paid' as const,
        closed: true,
      })),
      ...forgiven,
    ],
  };
}

async function forgiveOpenLessonDebtAboveWallet(
  client: PoolClient,
  payerId: string,
  parentMovementId?: string | null,
): Promise<CorrectionLessonEffect[]> {
  const payer = await loadStudent(client, payerId);
  const open = await listOpenFamilyLessonDebts(client, payerId);
  let excess = moneyCents(
    open.reduce((sum, lesson) => sum + Number(lesson.charge_debt_delta), 0) - Number(payer.debt),
  );
  if (excess <= 0) return [];

  const effects: CorrectionLessonEffect[] = [];
  for (const lesson of open) {
    if (excess <= 0) break;
    const need = Number(lesson.charge_debt_delta);
    const forgive = Math.min(need, excess);
    const left = moneyCents(need - forgive);
    const closed = left <= 0;
    if (closed) {
      await client.query(
        `UPDATE lessons
         SET charge_debt_delta = 0,
             balance_paid_applied = true,
             paid = true,
             updated_at = now()
         WHERE id = $1`,
        [lesson.id],
      );
    } else {
      await client.query(
        `UPDATE lessons
         SET charge_debt_delta = $1,
             updated_at = now()
         WHERE id = $2`,
        [left, lesson.id],
      );
    }
    await recordBalanceMovement(client, {
      studentId: payerId,
      chargedForStudentId: lesson.student_id !== payerId ? lesson.student_id : null,
      lessonId: lesson.id,
      occurredAt: lesson.start_utc,
      kind: 'lesson_forgive',
      prepaidDelta: 0,
      debtDelta: -forgive,
      parentMovementId: parentMovementId ?? null,
    });
    effects.push({
      lessonId: lesson.id,
      studentId: lesson.student_id,
      amount: forgive,
      startUtc: lesson.start_utc.toISOString(),
      effect: 'forgiven',
      closed,
    });
    excess = moneyCents(excess - forgive);
  }
  return effects;
}

export async function runAutoCompleteForTutor(
  tutorId: string,
  opts?: { from?: Date; to?: Date; studentId?: string },
): Promise<void> {
  const params: unknown[] = [tutorId];
  let extra = '';
  if (opts?.from && opts?.to) {
    extra += ` AND start_utc >= $${params.length + 1} AND start_utc < $${params.length + 2}`;
    params.push(opts.from.toISOString(), opts.to.toISOString());
  }
  if (opts?.studentId) {
    extra += ` AND student_id = $${params.length + 1}`;
    params.push(opts.studentId);
  }

  const client = await getPool().connect();
  let completed: LessonBalanceRow[] = [];
  try {
    await client.query('BEGIN');
    const claimed = await client.query<LessonBalanceRow>(
      `UPDATE lessons
       SET status = 'completed', updated_at = now()
       WHERE tutor_id = $1
         AND status = 'planned'
         AND start_utc < now()
         AND start_utc + (duration_min * interval '1 minute') <= now()${extra}
       RETURNING ${LESSON_BALANCE_SELECT}`,
      params,
    );
    completed = claimed.rows;
    for (const row of completed) {
      const student = await loadStudent(client, row.student_id);
      await applyLessonBalanceCharge(client, { ...row, status: 'completed' }, student);
      await syncPaidAfterCompletedCharge(client, row.id, false);
    }
    await client.query('COMMIT');
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    client.release();
  }

  for (const row of completed) {
    try {
      await recordLessonStatusActivity({
        tutorId,
        actor: 'system',
        lessonId: row.id,
        studentId: row.student_id,
        before: {
          status: 'planned',
          paid: row.paid,
          startUtc: row.start_utc.toISOString(),
          durationMin: row.duration_min,
          academicUnits: row.academic_units,
        },
        toStatus: 'completed',
      });
    } catch {
      // Activity log must never break auto-complete.
    }
  }
}

/** Materialize recurring lessons, then auto-complete anything that has already ended. */
export async function syncTutorLessonState(
  tutorId: string,
  opts?: { from?: Date; to?: Date; studentId?: string; autoComplete?: boolean },
): Promise<void> {
  await topUpRecurringSchedules(tutorId);
  if (opts?.autoComplete === false) return;
  await runAutoCompleteForTutor(tutorId, opts);
}
