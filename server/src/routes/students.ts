import { Router } from 'express';
import { z } from 'zod';
import { attachActivityEffects, attachCascadeEffects, recordActivity } from '../activityLog.js';
import { getPool, query } from '../db.js';
import { recordStudentBalancePatch, rewriteMovementToWalletChange } from '../balanceMovements.js';
import {
  reconcileLessonsAfterBalanceCorrection,
  settleLessonsFromBalanceTopUp,
  settleFamilyDebtsFromPrepaid,
  type CorrectionLessonEffect,
} from '../lessonBalance.js';
import { AppError } from '../errors.js';
import { deriveInitials } from '../auth/password.js';
import { toStudent, type StudentRow } from '../mappers.js';
import { isAppTimezone, resolveAppTimezone } from '../timezones.js';
import { validate } from '../validate.js';
import { requireAuth } from '../middleware/requireAuth.js';
import {
  archiveStudent,
  purgeArchivedStudent,
  restoreStudent,
} from '../studentLifecycle.js';
import { loadOpenLessonDebts, loadBillingDebtBreakdown } from '../billingDebt.js';
import {
  migrateDependentWalletToPayer,
} from '../billingWalletMigrate.js';
import {
  assertBalanceEditable,
  validateBillingPayer,
  validateBillingStudentAssignment,
} from '../billingStudent.js';
import { normalizeTelegramUsername } from '../telegramUsername.js';
import { loadOpenStudentVacationEmbeds } from '../vacations.js';
import { formatTaxBits, replenishTaxJournalNote } from '../taxReplenishments.js';

const telegramUsernameSchema = z
  .string()
  .trim()
  .max(64)
  .nullable()
  .transform((v) => normalizeTelegramUsername(v))
  .refine((v) => v === null || /^[A-Za-z0-9_]{5,32}$/.test(v), {
    message: 'Invalid Telegram username',
  });

const studentFieldsSchema = {
  name: z.string().min(1),
  initials: z.string().min(1).max(2).optional(),
  hue: z.number().int().min(0).max(360),
  tz: z.string().trim().min(1).refine(isAppTimezone, { message: 'Unknown timezone' }),
  meetUrl: z.string().url().nullable(),
  rate: z.number().min(0).nullable(),
  currency: z.string().length(3),
  note: z.string().nullable(),
  isGroup: z.boolean(),
  members: z.array(z.string()),
  balanceKind: z.literal('money'),
  prepaid: z.number().min(0),
  debt: z.number().min(0),
  telegramUsername: telegramUsernameSchema,
};

const createStudentSchema = z.object({
  name: studentFieldsSchema.name,
  initials: studentFieldsSchema.initials,
  hue: studentFieldsSchema.hue.default(250),
  tz: studentFieldsSchema.tz.optional(),
  meetUrl: studentFieldsSchema.meetUrl.optional(),
  rate: studentFieldsSchema.rate.optional(),
  currency: studentFieldsSchema.currency.default('EUR'),
  note: studentFieldsSchema.note.optional(),
  isGroup: studentFieldsSchema.isGroup.default(false),
  members: studentFieldsSchema.members.default([]),
  balanceKind: studentFieldsSchema.balanceKind.default('money'),
  prepaid: studentFieldsSchema.prepaid.default(0),
  debt: studentFieldsSchema.debt.default(0),
  excludeFromTaxes: z.boolean().optional(),
  billingStudentId: z.string().uuid().nullable().optional(),
  telegramUsername: studentFieldsSchema.telegramUsername.optional(),
});

const patchStudentSchema = z
  .object({
    name: studentFieldsSchema.name.optional(),
    initials: studentFieldsSchema.initials,
    hue: studentFieldsSchema.hue.optional(),
    tz: studentFieldsSchema.tz.optional(),
    meetUrl: studentFieldsSchema.meetUrl.optional(),
    rate: studentFieldsSchema.rate.optional(),
    currency: studentFieldsSchema.currency.optional(),
    note: studentFieldsSchema.note.optional(),
    isGroup: studentFieldsSchema.isGroup.optional(),
    members: studentFieldsSchema.members.optional(),
    balanceKind: studentFieldsSchema.balanceKind.optional(),
    prepaid: studentFieldsSchema.prepaid.optional(),
    debt: studentFieldsSchema.debt.optional(),
    receivedOn: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
    excludeFromTaxes: z.boolean().optional(),
    billingStudentId: z.string().uuid().nullable().optional(),
    telegramUsername: studentFieldsSchema.telegramUsername.optional(),
    /** Clear Telegram link (user id + username). */
    unlinkTelegram: z.literal(true).optional(),
  })
  .refine((data) => Object.keys(data).length > 0, {
    message: 'At least one field is required',
  });

const STUDENT_COLUMNS = `id, tutor_id, name, initials, hue, tz, meet_url, rate, currency, note,
              is_group, members, balance_kind, prepaid, debt, exclude_from_taxes, billing_student_id,
              telegram_user_id::text, telegram_username, archived_at, created_at`;

async function toStudentWithVacation(
  tutorId: string,
  row: StudentRow,
  openLessonDebt = 0,
  vacationMap?: Map<string, { id: string; startDate: string; endDate: string }>,
) {
  const map = vacationMap ?? (await loadOpenStudentVacationEmbeds(tutorId));
  return toStudent(row, openLessonDebt, map.get(row.id) ?? null);
}

export const studentsRouter = Router();

studentsRouter.use(requireAuth);

studentsRouter.get('/', async (req, res, next) => {
  try {
    const result = await query<StudentRow>(
      `SELECT ${STUDENT_COLUMNS}
       FROM students WHERE tutor_id = $1 AND archived_at IS NULL ORDER BY name`,
      [req.tutorId],
    );
    const openDebts = await loadOpenLessonDebts(
      req.tutorId!,
      result.rows.map((r) => r.id),
    );
    const vacations = await loadOpenStudentVacationEmbeds(req.tutorId!);
    res.json(
      result.rows.map((row) =>
        toStudent(row, openDebts.get(row.id) ?? 0, vacations.get(row.id) ?? null),
      ),
    );
  } catch (err) {
    next(err);
  }
});

studentsRouter.get('/archived/list', async (req, res, next) => {
  try {
    const result = await query<StudentRow>(
      `SELECT ${STUDENT_COLUMNS}
       FROM students
       WHERE tutor_id = $1 AND archived_at IS NOT NULL
       ORDER BY archived_at DESC`,
      [req.tutorId],
    );
    res.json(result.rows.map((row) => toStudent(row, 0)));
  } catch (err) {
    next(err);
  }
});

studentsRouter.get('/:id/billing-debt', async (req, res, next) => {
  try {
    const breakdown = await loadBillingDebtBreakdown(req.tutorId!, req.params.id);
    if (!breakdown) {
      throw new AppError('NOT_FOUND', 404, 'Student not found');
    }
    res.json(breakdown);
  } catch (err) {
    next(err);
  }
});

studentsRouter.get('/:id', async (req, res, next) => {
  try {
    const result = await query<StudentRow>(
      `SELECT ${STUDENT_COLUMNS}
       FROM students WHERE id = $1 AND tutor_id = $2`,
      [req.params.id, req.tutorId],
    );
    const row = result.rows[0];
    if (!row) {
      throw new AppError('NOT_FOUND', 404, 'Student not found');
    }
    const openDebts = await loadOpenLessonDebts(req.tutorId!, [row.id]);
    res.json(await toStudentWithVacation(req.tutorId!, row, openDebts.get(row.id) ?? 0));
  } catch (err) {
    next(err);
  }
});

studentsRouter.post('/', async (req, res, next) => {
  const client = await getPool().connect();
  try {
    const body = validate(createStudentSchema, req.body);

    const tutorResult = await client.query<{ timezone: string }>(
      'SELECT timezone FROM tutors WHERE id = $1',
      [req.tutorId],
    );
    const tutorTz = resolveAppTimezone(tutorResult.rows[0]?.timezone, 'UTC');
    const initials = body.initials ?? deriveInitials(body.name);
    const tz = body.tz ?? tutorTz;

    const billingStudentId = body.billingStudentId ?? null;
    if (body.isGroup && billingStudentId) {
      throw new AppError('VALIDATION', 400, 'Groups cannot use a shared billing account');
    }

    let balanceKind = body.balanceKind;
    let currency = body.currency;
    let prepaid = body.prepaid;
    let debt = body.debt;
    let excludeFromTaxes = body.excludeFromTaxes ?? false;
    const initialPrepaid = body.prepaid;
    const initialDebt = body.debt;
    const initialBalanceKind = body.balanceKind;
    const initialRate = body.rate ?? null;

    if (billingStudentId) {
      const payerRow = await validateBillingPayer(client, req.tutorId!, billingStudentId);
      currency = payerRow.currency;
      prepaid = 0;
      debt = 0;
      excludeFromTaxes = true;
    }

    if (body.telegramUsername) {
      const taken = await client.query<{ id: string }>(
        `SELECT id FROM students
         WHERE LOWER(telegram_username) = LOWER($1) AND archived_at IS NULL`,
        [body.telegramUsername],
      );
      if (taken.rows[0]) {
        throw new AppError('CONFLICT', 409, 'Telegram username is already used by another student');
      }
    }

    await client.query('BEGIN');

    const inserted = await client.query<StudentRow>(
      `INSERT INTO students (
         tutor_id, name, initials, hue, tz, meet_url, rate, currency, note,
         is_group, members, balance_kind, prepaid, debt, exclude_from_taxes, billing_student_id,
         telegram_username
       )
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17)
       RETURNING ${STUDENT_COLUMNS}`,
      [
        req.tutorId,
        body.name,
        initials,
        body.hue,
        tz,
        body.meetUrl ?? null,
        body.rate ?? null,
        currency,
        body.note ?? null,
        body.isGroup,
        body.members,
        balanceKind,
        prepaid,
        debt,
        excludeFromTaxes,
        billingStudentId,
        body.telegramUsername ?? null,
      ],
    );

    const row = inserted.rows[0]!;
    let settledLessons: Awaited<ReturnType<typeof settleFamilyDebtsFromPrepaid>> = [];
    if (billingStudentId) {
      await validateBillingStudentAssignment(
        client,
        req.tutorId!,
        row.id,
        billingStudentId,
      );
      await migrateDependentWalletToPayer(
        client,
        {
          id: row.id,
          prepaid: initialPrepaid,
          debt: initialDebt,
          balanceKind: initialBalanceKind,
          rate: initialRate,
        },
        billingStudentId,
      );
      if (initialPrepaid > 0 || initialDebt > 0) {
        settledLessons = await settleFamilyDebtsFromPrepaid(client, billingStudentId);
      }
    }

    await client.query('COMMIT');
    await attachCascadeEffects(
      res,
      req.tutorId!,
      'lesson_paid',
      'Урок отмечен оплаченным',
      settledLessons,
    );
    res.status(201).json(toStudent(row));
  } catch (err) {
    await client.query('ROLLBACK');
    next(err);
  } finally {
    client.release();
  }
});

studentsRouter.patch('/:id', async (req, res, next) => {
  const client = await getPool().connect();
  try {
    const body = validate(patchStudentSchema, req.body);

    await client.query('BEGIN');

    const before = await client.query<StudentRow>(
      `SELECT ${STUDENT_COLUMNS} FROM students WHERE id = $1 AND tutor_id = $2 FOR UPDATE`,
      [req.params.id, req.tutorId],
    );
    const beforeRow = before.rows[0];
    if (!beforeRow) {
      throw new AppError('NOT_FOUND', 404, 'Student not found');
    }
    if (beforeRow.archived_at) {
      throw new AppError('CONFLICT', 409, 'Cannot edit archived student');
    }

    const isDependent = beforeRow.billing_student_id != null;

    const balancePatchAttempt =
      (body.prepaid !== undefined && body.prepaid !== Number(beforeRow.prepaid)) ||
      (body.debt !== undefined && body.debt !== Number(beforeRow.debt)) ||
      (body.balanceKind !== undefined && body.balanceKind !== beforeRow.balance_kind) ||
      (body.excludeFromTaxes !== undefined &&
        body.excludeFromTaxes !== beforeRow.exclude_from_taxes);

    if (isDependent && balancePatchAttempt) {
      assertBalanceEditable(beforeRow);
    }

    if (isDependent && body.billingStudentId === null) {
      // unlinking — allow; balance stays 0
    } else if (
      isDependent &&
      body.billingStudentId !== undefined &&
      body.billingStudentId !== beforeRow.billing_student_id
    ) {
      throw new AppError(
        'CONFLICT',
        409,
        'Change billing payer by clearing the link first',
      );
    }

    if (body.billingStudentId !== undefined && body.billingStudentId !== null) {
      await validateBillingStudentAssignment(
        client,
        req.tutorId!,
        req.params.id,
        body.billingStudentId,
      );
    }

    const isNewBillingLink =
      body.billingStudentId !== undefined &&
      body.billingStudentId !== null &&
      beforeRow.billing_student_id === null;
    const dependentHadWallet =
      Number(beforeRow.prepaid) > 0 || Number(beforeRow.debt) > 0;

    if (isNewBillingLink && dependentHadWallet) {
      await migrateDependentWalletToPayer(
        client,
        {
          id: beforeRow.id,
          prepaid: Number(beforeRow.prepaid),
          debt: Number(beforeRow.debt),
          balanceKind: beforeRow.balance_kind,
          rate: beforeRow.rate !== null ? Number(beforeRow.rate) : null,
        },
        body.billingStudentId!,
      );
    }

    if (body.isGroup === true && (beforeRow.billing_student_id || body.billingStudentId)) {
      throw new AppError('VALIDATION', 400, 'Groups cannot use a shared billing account');
    }

    if (isDependent && body.currency !== undefined && body.currency !== beforeRow.currency) {
      throw new AppError(
        'CONFLICT',
        409,
        'Currency is synced from the billing payer',
      );
    }

    const fields: string[] = [];
    const values: unknown[] = [];
    let idx = 1;

    if (body.name !== undefined) {
      fields.push(`name = $${idx++}`);
      values.push(body.name);
    }
    if (body.initials !== undefined) {
      fields.push(`initials = $${idx++}`);
      values.push(body.initials);
    }
    if (body.hue !== undefined) {
      fields.push(`hue = $${idx++}`);
      values.push(body.hue);
    }
    if (body.tz !== undefined) {
      fields.push(`tz = $${idx++}`);
      values.push(body.tz);
    }
    if (body.meetUrl !== undefined) {
      fields.push(`meet_url = $${idx++}`);
      values.push(body.meetUrl);
    }
    if (body.rate !== undefined) {
      fields.push(`rate = $${idx++}`);
      values.push(body.rate);
    }
    if (body.currency !== undefined && body.billingStudentId === undefined) {
      fields.push(`currency = $${idx++}`);
      values.push(body.currency);
    }
    if (body.note !== undefined) {
      fields.push(`note = $${idx++}`);
      values.push(body.note);
    }
    if (body.isGroup !== undefined) {
      fields.push(`is_group = $${idx++}`);
      values.push(body.isGroup);
    }
    if (body.members !== undefined) {
      fields.push(`members = $${idx++}`);
      values.push(body.members);
    }
    if (body.balanceKind !== undefined && body.billingStudentId === undefined) {
      fields.push(`balance_kind = $${idx++}`);
      values.push(body.balanceKind);
    }
    if (body.prepaid !== undefined && body.billingStudentId === undefined) {
      fields.push(`prepaid = $${idx++}`);
      values.push(body.prepaid);
    }
    if (body.debt !== undefined && body.billingStudentId === undefined) {
      fields.push(`debt = $${idx++}`);
      values.push(body.debt);
    }
    if (body.excludeFromTaxes !== undefined && body.billingStudentId === undefined) {
      fields.push(`exclude_from_taxes = $${idx++}`);
      values.push(body.excludeFromTaxes);
    }
    if (body.billingStudentId !== undefined) {
      fields.push(`billing_student_id = $${idx++}`);
      values.push(body.billingStudentId);
      if (body.billingStudentId !== null) {
        const payerRow = await validateBillingPayer(
          client,
          req.tutorId!,
          body.billingStudentId,
        );
        fields.push(`prepaid = $${idx++}`);
        values.push(0);
        fields.push(`debt = $${idx++}`);
        values.push(0);
        fields.push(`balance_kind = $${idx++}`);
        values.push(payerRow.balance_kind);
        fields.push(`currency = $${idx++}`);
        values.push(payerRow.currency);
        fields.push(`exclude_from_taxes = $${idx++}`);
        values.push(true);
      } else if (beforeRow.billing_student_id) {
        fields.push(`exclude_from_taxes = $${idx++}`);
        values.push(false);
      }
    }
    if (body.unlinkTelegram === true) {
      fields.push(`telegram_user_id = $${idx++}`);
      values.push(null);
      fields.push(`telegram_username = $${idx++}`);
      values.push(null);
    } else if (body.telegramUsername !== undefined) {
      if (body.telegramUsername !== null) {
        const taken = await client.query<{ id: string }>(
          `SELECT id FROM students
           WHERE LOWER(telegram_username) = LOWER($1)
             AND id <> $2
             AND archived_at IS NULL`,
          [body.telegramUsername, req.params.id],
        );
        if (taken.rows[0]) {
          throw new AppError('CONFLICT', 409, 'Telegram username is already used by another student');
        }
      }
      fields.push(`telegram_username = $${idx++}`);
      values.push(body.telegramUsername);
      if (body.telegramUsername === null) {
        fields.push(`telegram_user_id = $${idx++}`);
        values.push(null);
      }
    }

    if (fields.length === 0) {
      await client.query('ROLLBACK');
      throw new AppError('VALIDATION', 400, 'No fields to update');
    }

    values.push(req.params.id, req.tutorId);
    const idParam = idx++;
    const tutorParam = idx;

    const result = await client.query<StudentRow>(
      `UPDATE students SET ${fields.join(', ')}
       WHERE id = $${idParam} AND tutor_id = $${tutorParam}
       RETURNING ${STUDENT_COLUMNS}`,
      values,
    );
    const row = result.rows[0];
    if (!row) {
      throw new AppError('NOT_FOUND', 404, 'Student not found');
    }

    const settledLessons: Awaited<ReturnType<typeof settleFamilyDebtsFromPrepaid>> = [];
    let correctionEffects: CorrectionLessonEffect[] = [];
    let requestedNet: number | null = null;
    if (isNewBillingLink && dependentHadWallet) {
      settledLessons.push(
        ...(await settleFamilyDebtsFromPrepaid(client, body.billingStudentId!)),
      );
    }

    let balanceKindChanged = false;
    let prepaidTopUp = false;
    let replenishId: string | null = null;
    if (body.prepaid !== undefined || body.debt !== undefined) {
      if (row.billing_student_id) {
        throw new AppError(
          'CONFLICT',
          409,
          'Balance is managed by the billing payer; edit the payer account instead',
        );
      }
      balanceKindChanged =
        body.balanceKind !== undefined && body.balanceKind !== beforeRow.balance_kind;
      prepaidTopUp =
        body.prepaid !== undefined &&
        body.debt === undefined &&
        Number(row.prepaid) > Number(beforeRow.prepaid);
      replenishId = await recordStudentBalancePatch(
        client,
        row.id,
        Number(beforeRow.prepaid),
        Number(beforeRow.debt),
        Number(row.prepaid),
        Number(row.debt),
        {
          balanceKindChanged,
          prepaidTopUp,
          receivedOn: prepaidTopUp ? body.receivedOn : undefined,
        },
      );
      if (!balanceKindChanged && prepaidTopUp) {
        settledLessons.push(
          ...(await settleLessonsFromBalanceTopUp(
            client,
            row.id,
            Number(beforeRow.prepaid),
            Number(beforeRow.debt),
            Number(row.prepaid),
            Number(row.debt),
            replenishId,
          )),
        );
      } else if (!balanceKindChanged && body.debt !== undefined) {
        requestedNet = Number(row.prepaid) - Number(row.debt);
        const reconciled = await reconcileLessonsAfterBalanceCorrection(
          client,
          row.id,
          Number(beforeRow.prepaid),
          Number(row.prepaid),
          replenishId,
        );
        settledLessons.push(...reconciled.settled);
        correctionEffects = reconciled.effects;
        if (replenishId) {
          await rewriteMovementToWalletChange(
            client,
            replenishId,
            row.id,
            Number(beforeRow.prepaid),
            Number(beforeRow.debt),
          );
        }
      }
    }

    await client.query('COMMIT');
    if (!balanceKindChanged && prepaidTopUp) {
      const delta = Number(row.prepaid) - Number(beforeRow.prepaid);
      const note = replenishTaxJournalNote({
        excludeFromTaxes: row.exclude_from_taxes,
        prepaidDelta: delta,
        balanceKind: row.balance_kind,
        rate: row.rate != null ? Number(row.rate) : null,
        currency: row.currency,
        receivedOn: body.receivedOn ?? null,
      });
      attachActivityEffects(res, [{ type: 'tax', summary: note.summary }]);
      if (note.failure) {
        const bits = formatTaxBits({
          amount: note.amount,
          currency: note.currency,
          receivedOn: note.receivedOn,
        });
        await recordActivity({
          tutorId: req.tutorId!,
          status: 'error',
          actor: 'system',
          action: 'create',
          entityType: 'tax',
          entityId: replenishId,
          entityLabel: row.name,
          studentId: row.id,
          summary: bits
            ? `Не удалось учесть пополнение в налогах · ${bits} · ${row.name}`
            : `Не удалось учесть пополнение в налогах · ${row.name}`,
          details: {
            studentName: row.name,
            studentId: row.id,
            after: {
              amount: note.amount,
              currency: note.currency,
              receivedOn: note.receivedOn,
            },
          },
          errorCode: 'TAX_SKIPPED',
          errorMessage: note.failure,
        });
      }
    }
    await attachCascadeEffects(
      res,
      req.tutorId!,
      'lesson_paid',
      'Урок отмечен оплаченным',
      settledLessons,
    );
    const fresh = await query<StudentRow>(
      `SELECT ${STUDENT_COLUMNS} FROM students WHERE id = $1 AND tutor_id = $2`,
      [row.id, req.tutorId],
    );
    const responseRow = fresh.rows[0] ?? row;
    const openDebts = await loadOpenLessonDebts(req.tutorId!, [responseRow.id]);
    const studentDto = await toStudentWithVacation(
      req.tutorId!,
      responseRow,
      openDebts.get(responseRow.id) ?? 0,
    );
    const resultNet = Number(responseRow.prepaid) - Number(responseRow.debt);
    const explain =
      requestedNet != null &&
      (correctionEffects.length > 0 || Math.abs(requestedNet - resultNet) > 0.009);
    if (!explain || requestedNet == null) {
      res.json(studentDto);
      return;
    }
    const nameIds = [...new Set(correctionEffects.map((effect) => effect.studentId))];
    const names =
      nameIds.length === 0
        ? []
        : (
            await query<{ id: string; name: string }>(
              `SELECT id, name FROM students WHERE id = ANY($1::uuid[])`,
              [nameIds],
            )
          ).rows;
    const nameById = new Map(names.map((name) => [name.id, name.name]));
    res.json({
      ...studentDto,
      correction: {
        requestedNet,
        resultNet,
        lessons: correctionEffects.map((effect) => ({
          ...effect,
          studentName: nameById.get(effect.studentId) ?? '',
        })),
      },
    });
  } catch (err) {
    await client.query('ROLLBACK');
    next(err);
  } finally {
    client.release();
  }
});

studentsRouter.post('/:id/archive', async (req, res, next) => {
  try {
    const { cancelledLessons, pausedScheduleCount } = await archiveStudent(
      req.tutorId!,
      req.params.id,
    );
    if (pausedScheduleCount === 1) {
      attachActivityEffects(res, [
        { type: 'schedule_pause', summary: 'Отключено повторяющееся расписание' },
      ]);
    } else if (pausedScheduleCount > 1) {
      attachActivityEffects(res, [
        {
          type: 'schedule_pause',
          summary: `Отключены повторяющиеся расписания · ${pausedScheduleCount}`,
        },
      ]);
    }
    await attachCascadeEffects(
      res,
      req.tutorId!,
      'lesson_cancel',
      'Отменён запланированный урок',
      cancelledLessons,
    );
    const result = await query<StudentRow>(
      `SELECT ${STUDENT_COLUMNS} FROM students WHERE id = $1 AND tutor_id = $2`,
      [req.params.id, req.tutorId],
    );
    res.json(await toStudentWithVacation(req.tutorId!, result.rows[0]!));
  } catch (err) {
    next(err);
  }
});

studentsRouter.post('/:id/restore', async (req, res, next) => {
  try {
    await restoreStudent(req.tutorId!, req.params.id);
    const result = await query<StudentRow>(
      `SELECT ${STUDENT_COLUMNS} FROM students WHERE id = $1 AND tutor_id = $2`,
      [req.params.id, req.tutorId],
    );
    res.json(await toStudentWithVacation(req.tutorId!, result.rows[0]!));
  } catch (err) {
    next(err);
  }
});

studentsRouter.delete('/:id', async (req, res, next) => {
  try {
    await purgeArchivedStudent(req.tutorId!, req.params.id);
    res.status(204).send();
  } catch (err) {
    next(err);
  }
});
