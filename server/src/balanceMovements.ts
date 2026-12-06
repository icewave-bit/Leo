import type { PoolClient } from 'pg';
import type { BalanceKind } from './types.js';

export type BalanceMovementKind =
  | 'replenish'
  | 'manual'
  | 'lesson_charge'
  | 'lesson_paid'
  | 'lesson_forgive'
  | 'lesson_reverse';

export async function recordBalanceMovement(
  client: PoolClient,
  input: {
    studentId: string;
    /** Lesson attendee when balance is charged via a shared payer account. */
    chargedForStudentId?: string | null;
    lessonId?: string | null;
    occurredAt?: Date;
    /** YYYY-MM-DD — фактическая дата поступления средств */
    receivedOn?: string;
    kind: BalanceMovementKind;
    prepaidDelta: number;
    debtDelta: number;
    /** Override movement kind classification (e.g. balance-kind switch → manual). */
    forceKind?: BalanceMovementKind;
    parentMovementId?: string | null;
  },
): Promise<string | null> {
  const snap = await client.query<{
    prepaid: string;
    debt: string;
    tutor_id: string;
    balance_kind: BalanceKind;
  }>(
    `SELECT prepaid, debt, tutor_id, balance_kind FROM students WHERE id = $1`,
    [input.studentId],
  );
  const row = snap.rows[0];
  if (!row) return null;

  const inserted = await client.query<{ id: string }>(
    `INSERT INTO balance_movements (
       tutor_id, student_id, charged_for_student_id, lesson_id, occurred_at, received_on, kind,
       prepaid_delta, debt_delta, prepaid_after, debt_after, balance_kind, parent_movement_id
     ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13)
     RETURNING id`,
    [
      row.tutor_id,
      input.studentId,
      input.chargedForStudentId ?? null,
      input.lessonId ?? null,
      (input.occurredAt ?? new Date()).toISOString(),
      input.receivedOn ?? null,
      input.forceKind ?? input.kind,
      input.prepaidDelta,
      input.debtDelta,
      Number(row.prepaid),
      Number(row.debt),
      row.balance_kind,
      input.parentMovementId ?? null,
    ],
  );
  return inserted.rows[0]?.id ?? null;
}

/** Point a correction row at the wallet after lessons were paid or forgiven. */
export async function rewriteMovementToWalletChange(
  client: PoolClient,
  movementId: string,
  studentId: string,
  prepaidBefore: number,
  debtBefore: number,
): Promise<void> {
  const snap = await client.query<{ prepaid: string; debt: string }>(
    `SELECT prepaid, debt FROM students WHERE id = $1`,
    [studentId],
  );
  const row = snap.rows[0];
  if (!row) return;
  const prepaid = Number(row.prepaid);
  const debt = Number(row.debt);
  await client.query(
    `UPDATE balance_movements
     SET prepaid_delta = $2, debt_delta = $3, prepaid_after = $4, debt_after = $5
     WHERE id = $1`,
    [movementId, prepaid - prepaidBefore, debt - debtBefore, prepaid, debt],
  );
}

export async function recordStudentBalancePatch(
  client: PoolClient,
  studentId: string,
  prepaidBefore: number,
  debtBefore: number,
  prepaidAfter: number,
  debtAfter: number,
  opts?: {
    balanceKindChanged?: boolean;
    prepaidTopUp?: boolean;
    receivedOn?: string;
  },
): Promise<string | null> {
  // Unit conversion (lessons ↔ money) rewrites stored amounts; not a real balance event.
  if (opts?.balanceKindChanged) return null;

  const prepaidDelta = prepaidAfter - prepaidBefore;
  const debtDelta = debtAfter - debtBefore;
  if (Math.abs(prepaidDelta) < 1e-9 && Math.abs(debtDelta) < 1e-9) return null;

  const kind: BalanceMovementKind = opts?.prepaidTopUp ? 'replenish' : 'manual';

  return recordBalanceMovement(client, {
    studentId,
    kind,
    prepaidDelta: prepaidAfter - prepaidBefore,
    debtDelta,
    receivedOn: opts?.receivedOn,
  });
}
