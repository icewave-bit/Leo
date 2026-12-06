-- Wallet amounts are money. Lesson counts are a client input, converted by rate before they are stored.
-- Charge snapshots and ledger rows that were recorded in lessons are scaled by the wallet rate.
-- A lessons figure is NUMERIC(12,2) and a rate is NUMERIC(10,2). Their product can exceed
-- NUMERIC(12,2), so the money columns are widened first and every such row is converted.

ALTER TABLE students
  ALTER COLUMN prepaid TYPE NUMERIC(20, 2),
  ALTER COLUMN debt TYPE NUMERIC(20, 2);

ALTER TABLE lessons
  ALTER COLUMN charge_prepaid_delta TYPE NUMERIC(20, 2),
  ALTER COLUMN charge_debt_delta TYPE NUMERIC(20, 2);

ALTER TABLE balance_movements
  ALTER COLUMN prepaid_delta TYPE NUMERIC(20, 2),
  ALTER COLUMN debt_delta TYPE NUMERIC(20, 2),
  ALTER COLUMN prepaid_after TYPE NUMERIC(20, 2),
  ALTER COLUMN debt_after TYPE NUMERIC(20, 2);

UPDATE lessons l
SET
  charge_prepaid_delta = ROUND((l.charge_prepaid_delta * x.rate)::numeric, 2),
  charge_debt_delta = ROUND((l.charge_debt_delta * x.rate)::numeric, 2)
FROM (
  SELECT DISTINCT ON (m.lesson_id) m.lesson_id, s.rate
  FROM balance_movements m
  JOIN students s ON s.id = m.student_id
  WHERE m.kind = 'lesson_charge'
    AND m.balance_kind = 'lessons'
    AND m.lesson_id IS NOT NULL
    AND s.rate IS NOT NULL
    AND s.rate > 0
  ORDER BY m.lesson_id, m.occurred_at DESC
) x
WHERE l.id = x.lesson_id;

UPDATE balance_movements m
SET
  prepaid_delta = ROUND((m.prepaid_delta * s.rate)::numeric, 2),
  debt_delta = ROUND((m.debt_delta * s.rate)::numeric, 2),
  prepaid_after = ROUND((m.prepaid_after * s.rate)::numeric, 2),
  debt_after = ROUND((m.debt_after * s.rate)::numeric, 2),
  balance_kind = 'money'
FROM students s
WHERE m.student_id = s.id
  AND m.balance_kind = 'lessons'
  AND s.rate IS NOT NULL
  AND s.rate > 0;

UPDATE students
SET
  prepaid = ROUND((prepaid * rate)::numeric, 2),
  debt = ROUND((debt * rate)::numeric, 2),
  balance_kind = 'money'
WHERE balance_kind = 'lessons'
  AND rate IS NOT NULL
  AND rate > 0;

UPDATE students SET balance_kind = 'money' WHERE balance_kind = 'lessons';
UPDATE balance_movements SET balance_kind = 'money' WHERE balance_kind = 'lessons';

ALTER TABLE students DROP CONSTRAINT IF EXISTS students_balance_kind_check;
ALTER TABLE students
  ADD CONSTRAINT students_balance_kind_check CHECK (balance_kind = 'money');

ALTER TABLE balance_movements DROP CONSTRAINT IF EXISTS balance_movements_balance_kind_check;
ALTER TABLE balance_movements
  ADD CONSTRAINT balance_movements_balance_kind_check CHECK (balance_kind = 'money');
