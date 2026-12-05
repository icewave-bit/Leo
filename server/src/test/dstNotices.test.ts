import { describe, it, beforeAll, afterAll, beforeEach, expect } from 'vitest';
import type { Express } from 'express';
import request from 'supertest';
import { createApp } from '../app.js';
import { resetConfigCache } from '../config.js';
import { query } from '../db.js';
import { setupTestDb, teardownTestDb } from './db.js';
import { registerTutor } from './helpers.js';

describe('in-app dst notices', () => {
  let app: Express;

  beforeAll(async () => {
    await setupTestDb();
  });

  beforeEach(async () => {
    await setupTestDb();
    resetConfigCache();
    app = await createApp();
  });

  afterAll(async () => {
    await teardownTestDb();
  });

  it('lists affected students and marks notice read', async () => {
    const { agent, tutorId } = await registerTutor(app, { timezone: 'Europe/Moscow' });
    const a = await agent
      .post('/api/students')
      .send({
        name: 'Anna',
        hue: 100,
        currency: 'EUR',
        prepaid: 0,
        debt: 0,
        tz: 'Europe/Berlin',
        meetUrl: 'https://meet.google.com/a',
      })
      .expect(201);
    const b = await agent
      .post('/api/students')
      .send({
        name: 'Boris',
        hue: 140,
        currency: 'EUR',
        prepaid: 0,
        debt: 0,
        tz: 'Europe/Berlin',
        meetUrl: 'https://meet.google.com/b',
      })
      .expect(201);
    await agent
      .post('/api/students')
      .send({
        name: 'Masha',
        hue: 180,
        currency: 'EUR',
        prepaid: 0,
        debt: 0,
        tz: 'Europe/Moscow',
        meetUrl: 'https://meet.google.com/m',
      })
      .expect(201);

    // Freeze "now" by inserting lessons around Berlin spring 2026; API uses Date.now().
    // Patch DB clock isn't available — call service with fixed now via direct module.
    const { getUnreadDstNoticeForTutor, markDstNoticeRead } = await import('../dstNotices.js');
    const now = new Date('2026-03-22T12:00:00.000Z');
    await query(
      `INSERT INTO lessons (tutor_id, student_id, start_utc, duration_min, status)
       VALUES ($1, $2, $3, 60, 'planned'), ($1, $4, $3, 60, 'planned')`,
      [tutorId, a.body.id, '2026-03-30T10:00:00.000Z', b.body.id],
    );

    const notice = await getUnreadDstNoticeForTutor(tutorId, now);
    expect(notice).not.toBeNull();
    expect(notice!.students.map((s) => s.name).sort()).toEqual(['Anna', 'Boris']);
    expect(notice!.transitions).toEqual([
      expect.objectContaining({
        zone: 'Europe/Berlin',
        at: '2026-03-29T01:00:00.000Z',
        fromOffsetMin: 60,
        toOffsetMin: 120,
      }),
    ]);

    await markDstNoticeRead(tutorId, notice!.noticeKey);
    expect(await getUnreadDstNoticeForTutor(tutorId, now)).toBeNull();

    const http = await agent.get('/api/dst-notices').expect(200);
    // Live clock may not be near March 2026 — unread may be null via HTTP.
    expect(http.body).toHaveProperty('notice');
  });

  it('POST /api/dst-notices/read requires auth and noticeKey', async () => {
    await request(app).post('/api/dst-notices/read').send({ noticeKey: 'x' }).expect(401);
    const { agent } = await registerTutor(app);
    await agent.post('/api/dst-notices/read').send({}).expect(400);
    await agent.post('/api/dst-notices/read').send({ noticeKey: 'abc' }).expect(204);
  });
});
