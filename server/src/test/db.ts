import pg from 'pg';
import { runMigrations } from '../migrate.js';
import { setPoolForTests, closePool } from '../db.js';

let migrationsApplied = false;

export async function setupTestDb(): Promise<pg.Pool> {
  const url = process.env.TEST_DATABASE_URL ?? process.env.DATABASE_URL;
  if (!url) throw new Error('TEST_DATABASE_URL is required');

  const { waitForActivityLog } = await import('../middleware/activityLog.js');
  await waitForActivityLog();

  if (!migrationsApplied) {
    await runMigrations(url);
    migrationsApplied = true;
  }

  await closePool();
  const pool = new pg.Pool({ connectionString: url });
  setPoolForTests(pool);
  await truncateAll(pool);
  return pool;
}

export async function truncateAll(pool: pg.Pool): Promise<void> {
  await pool.query(`
    TRUNCATE TABLE vacation_hidden_items, vacations, tutor_dst_notice_reads, telegram_notification_outbox, telegram_sent_reminders, lessons, recurring_schedule_skips, recurring_schedules, students, tutors RESTART IDENTITY CASCADE
  `);
  try {
    await pool.query('DELETE FROM session');
  } catch {
    // session table is created on first app boot
  }
}

export async function teardownTestDb(): Promise<void> {
  await closePool();
  migrationsApplied = false;
}
