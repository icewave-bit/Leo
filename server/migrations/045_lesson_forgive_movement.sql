-- A forgiven lesson is not cash. The row explains which lesson a correction closed.
ALTER TABLE balance_movements DROP CONSTRAINT IF EXISTS balance_movements_kind_check;
ALTER TABLE balance_movements
  ADD CONSTRAINT balance_movements_kind_check CHECK (kind IN (
    'replenish', 'manual', 'lesson_charge', 'lesson_paid', 'lesson_forgive', 'lesson_reverse'
  ));
