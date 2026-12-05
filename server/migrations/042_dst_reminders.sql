ALTER TABLE telegram_sent_reminders
  DROP CONSTRAINT IF EXISTS telegram_sent_reminders_kind_check;

ALTER TABLE telegram_sent_reminders
  ADD CONSTRAINT telegram_sent_reminders_kind_check
  CHECK (kind IN ('lesson', 'personal', 'dst'));

CREATE TABLE tutor_dst_notice_reads (
  tutor_id UUID NOT NULL REFERENCES tutors (id) ON DELETE CASCADE,
  notice_key TEXT NOT NULL,
  read_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (tutor_id, notice_key)
);
