ALTER TABLE tutors
  ADD COLUMN IF NOT EXISTS week_counter_personal_group_ids UUID[] NOT NULL DEFAULT '{}';
