import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { Express } from 'express';
import request from 'supertest';
import { createApp } from '../app.js';
import { getPool, query } from '../db.js';
import { coerceAppTimezone, TIMEZONES } from '../timezones.js';
import { setupTestDb, teardownTestDb } from './db.js';
import { registerTutor } from './helpers.js';

const migrationSql = readFileSync(
  join(dirname(fileURLToPath(import.meta.url)), '../../migrations/043_app_timezones.sql'),
  'utf8',
);

function migrationFunctionsSql(): string {
  const start = migrationSql.indexOf('-- migrate-tz:functions');
  const end = migrationSql.indexOf('-- migrate-tz:rewrite');
  if (start < 0 || end < 0) throw new Error('migration function markers missing');
  return migrationSql.slice(start, end);
}

const LEGACY_ZONES = [
  'Europe/Minsk',
  'Europe/Istanbul',
  'Europe/London',
  'Europe/Paris',
  'Europe/Kiev',
  'Asia/Calcutta',
  'Asia/Hong_Kong',
  'America/Phoenix',
  'Pacific/Auckland',
  'GMT',
  'Asia/Colombo',
  'not-a-zone',
  '',
  'UTC',
  'Europe/Moscow',
  'Asia/Tokyo',
];

describe('timezone catalog migration', () => {
  let app: Express;

  beforeAll(async () => {
    await setupTestDb();
    await query(migrationFunctionsSql());
  });

  beforeEach(async () => {
    await setupTestDb();
    app = await createApp();
  });

  afterAll(async () => {
    await query('DROP FUNCTION IF EXISTS coerce_app_timezone(text)');
    await query('DROP FUNCTION IF EXISTS app_tz_offset_minutes(text, timestamptz)');
    await teardownTestDb();
  });

  it('maps legacy zones the same way the app does', async () => {
    for (const zone of LEGACY_ZONES) {
      const result = await query<{ tz: string }>('SELECT coerce_app_timezone($1) AS tz', [zone]);
      expect(result.rows[0]?.tz, zone).toBe(coerceAppTimezone(zone));
    }
    for (const zone of TIMEZONES) {
      expect(migrationSql).toContain(`'${zone}'`);
    }
  });

  it('rewrites stored zone ids and leaves lesson instants in place', async () => {
    const { agent, tutorId } = await registerTutor(app, { timezone: 'Europe/Moscow' });
    const student = await agent
      .post('/api/students')
      .send({
        name: 'Minsk Student',
        hue: 200,
        currency: 'EUR',
        prepaid: 0,
        debt: 0,
        tz: 'Europe/Berlin',
        meetUrl: 'https://meet.google.com/tz-keep',
      })
      .expect(201);
    const startUtc = '2026-06-15T07:30:00.000Z';
    const lesson = await agent
      .post('/api/lessons')
      .send({ studentId: student.body.id, startUtc, durationMin: 60 })
      .expect(201);

    const client = await getPool().connect();
    try {
      await client.query('BEGIN');
      await client.query('ALTER TABLE tutors DROP CONSTRAINT tutors_timezone_check');
      await client.query('ALTER TABLE students DROP CONSTRAINT students_tz_check');
      await client.query(`UPDATE tutors SET timezone = 'Europe/Minsk' WHERE id = $1`, [tutorId]);
      await client.query(`UPDATE students SET tz = 'Europe/Paris' WHERE id = $1`, [
        student.body.id,
      ]);
      await client.query(
        `UPDATE tutors
         SET timezone = coerce_app_timezone(timezone)
         WHERE timezone IS DISTINCT FROM coerce_app_timezone(timezone)`,
      );
      await client.query(
        `UPDATE students
         SET tz = coerce_app_timezone(tz)
         WHERE tz IS DISTINCT FROM coerce_app_timezone(tz)`,
      );

      const tutor = await client.query<{ timezone: string }>(
        'SELECT timezone FROM tutors WHERE id = $1',
        [tutorId],
      );
      const storedStudent = await client.query<{ tz: string }>(
        'SELECT tz FROM students WHERE id = $1',
        [student.body.id],
      );
      const storedLesson = await client.query<{ start_utc: Date }>(
        'SELECT start_utc FROM lessons WHERE id = $1',
        [lesson.body.id],
      );
      expect(tutor.rows[0]?.timezone).toBe('Europe/Moscow');
      expect(storedStudent.rows[0]?.tz).toBe('Europe/Berlin');
      expect(storedLesson.rows[0]?.start_utc.toISOString()).toBe(startUtc);
    } finally {
      await client.query('ROLLBACK');
      client.release();
    }

    const listed = await agent
      .get('/api/lessons')
      .query({ from: '2026-06-01T00:00:00.000Z', to: '2026-07-01T00:00:00.000Z' })
      .expect(200);
    expect(listed.body).toEqual([
      expect.objectContaining({ id: lesson.body.id, startUtc }),
    ]);
  });

  it('rejects a legacy zone write after the catalog constraint is in place', async () => {
    const { tutorId } = await registerTutor(app, { timezone: 'UTC' });
    await expect(
      query(`UPDATE tutors SET timezone = 'Europe/London' WHERE id = $1`, [tutorId]),
    ).rejects.toThrow(/tutors_timezone_check/);
    const row = await query<{ timezone: string }>('SELECT timezone FROM tutors WHERE id = $1', [
      tutorId,
    ]);
    expect(row.rows[0]?.timezone).toBe('UTC');
  });
});
