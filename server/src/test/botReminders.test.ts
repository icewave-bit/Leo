import { describe, it, beforeAll, afterAll, beforeEach, expect } from 'vitest';
import type { Express } from 'express';
import request from 'supertest';
import { listDueReminders, markRemindersSent } from '../botReminders.js';
import { createApp } from '../app.js';
import { loadConfig, resetConfigCache } from '../config.js';
import { query } from '../db.js';
import { ensureDefaultPersonalEventGroups } from '../personalEventGroups.js';
import { setupTestDb, teardownTestDb } from './db.js';
import { registerTutor } from './helpers.js';

function botToken(): string {
  return loadConfig().BOT_API_TOKEN;
}

async function linkTelegram(agent: request.Agent, app: Express, telegramUserId: string) {
  const codeRes = await agent.post('/api/auth/telegram/link-code').expect(201);
  await request(app)
    .post('/api/bot/link')
    .set('Authorization', `Bearer ${botToken()}`)
    .send({ code: codeRes.body.code, telegramUserId })
    .expect(200);
}

async function createStudent(agent: request.Agent, name = 'Leo') {
  const res = await agent
    .post('/api/students')
    .send({
      name,
      hue: 120,
      currency: 'EUR',
      prepaid: 0,
      debt: 0,
      meetUrl: 'https://meet.google.com/abc-defg-hij',
    })
    .expect(201);
  return res.body as { id: string };
}

async function insertLesson(opts: {
  tutorId: string;
  studentId: string;
  startUtc: Date;
  status?: string;
}) {
  const result = await query<{ id: string }>(
    `INSERT INTO lessons (tutor_id, student_id, start_utc, duration_min, status)
     VALUES ($1, $2, $3, 60, $4)
     RETURNING id`,
    [opts.tutorId, opts.studentId, opts.startUtc.toISOString(), opts.status ?? 'planned'],
  );
  return result.rows[0]!.id;
}

describe('bot due reminders', () => {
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

  it('GET /api/bot/reminders/due requires bearer and does not need telegram user id', async () => {
    await request(app).get('/api/bot/reminders/due').expect(401);

    const res = await request(app)
      .get('/api/bot/reminders/due')
      .set('Authorization', `Bearer ${botToken()}`)
      .expect(200);
    expect(res.body.reminders).toEqual([]);
  });

  it('returns planned tutor lesson inside the lead window', async () => {
    const { agent, tutorId } = await registerTutor(app, { timezone: 'UTC' });
    await linkTelegram(agent, app, '424201');
    const student = await createStudent(agent);
    const now = new Date('2026-08-15T12:00:00.000Z');
    const lessonId = await insertLesson({
      tutorId,
      studentId: student.id,
      startUtc: new Date('2026-08-15T12:20:00.000Z'),
    });

    const reminders = await listDueReminders(now);
    expect(reminders).toHaveLength(1);
    expect(reminders[0]).toMatchObject({
      kind: 'lesson',
      telegramUserId: 424201,
      role: 'tutor',
      timezone: 'UTC',
      leadMinutes: 30,
      silent: false,
      lesson: {
        id: lessonId,
        studentName: 'Leo',
        status: 'planned',
        meetUrl: 'https://meet.google.com/abc-defg-hij',
        unpaid: false,
      },
    });
  });

  it('marks lesson reminder unpaid when wallet cannot cover the charge', async () => {
    const { agent, tutorId } = await registerTutor(app, { timezone: 'UTC' });
    await linkTelegram(agent, app, '424221');
    const short = await agent
      .post('/api/students')
      .send({ name: 'Short', hue: 1, currency: 'EUR', rate: 20, prepaid: 0, debt: 0 })
      .expect(201);
    const covered = await agent
      .post('/api/students')
      .send({ name: 'Covered', hue: 2, currency: 'EUR', rate: 20, prepaid: 40, debt: 0 })
      .expect(201);
    const now = new Date('2026-08-15T12:00:00.000Z');
    await insertLesson({
      tutorId,
      studentId: short.body.id,
      startUtc: new Date('2026-08-15T12:20:00.000Z'),
    });
    await insertLesson({
      tutorId,
      studentId: covered.body.id,
      startUtc: new Date('2026-08-15T12:25:00.000Z'),
    });

    const reminders = await listDueReminders(now);
    const byName = Object.fromEntries(
      reminders.map((r) => [r.lesson?.studentName, r.lesson?.unpaid]),
    );
    expect(byName.Short).toBe(true);
    expect(byName.Covered).toBe(false);
  });

  it('uses family payer wallet for reminder unpaid', async () => {
    const { agent, tutorId } = await registerTutor(app, { timezone: 'UTC' });
    await linkTelegram(agent, app, '424222');
    const payer = await agent
      .post('/api/students')
      .send({ name: 'Payer', hue: 1, currency: 'EUR', rate: 20, prepaid: 0, debt: 0 })
      .expect(201);
    const child = await agent
      .post('/api/students')
      .send({
        name: 'Child',
        hue: 2,
        currency: 'EUR',
        rate: 20,
        billingStudentId: payer.body.id,
      })
      .expect(201);
    const now = new Date('2026-08-15T12:00:00.000Z');
    await insertLesson({
      tutorId,
      studentId: child.body.id,
      startUtc: new Date('2026-08-15T12:20:00.000Z'),
    });

    const reminders = await listDueReminders(now);
    expect(reminders).toHaveLength(1);
    expect(reminders[0]?.lesson?.unpaid).toBe(true);
  });

  it('skips lessons outside the lead window', async () => {
    const { agent, tutorId } = await registerTutor(app, { timezone: 'UTC' });
    await linkTelegram(agent, app, '424202');
    const student = await createStudent(agent);
    const now = new Date('2026-08-15T12:00:00.000Z');
    await insertLesson({
      tutorId,
      studentId: student.id,
      startUtc: new Date('2026-08-15T14:00:00.000Z'),
    });

    expect(await listDueReminders(now)).toEqual([]);
  });

  it('includes a lesson that starts after midnight in the lead window', async () => {
    const { agent, tutorId } = await registerTutor(app, { timezone: 'UTC' });
    await linkTelegram(agent, app, '424203');
    const student = await createStudent(agent);
    const now = new Date('2026-08-15T23:50:00.000Z');
    const lessonId = await insertLesson({
      tutorId,
      studentId: student.id,
      startUtc: new Date('2026-08-16T00:10:00.000Z'),
    });

    const reminders = await listDueReminders(now);
    expect(reminders).toHaveLength(1);
    expect(reminders[0]?.lesson?.id).toBe(lessonId);
  });

  it('skips already sent reminders', async () => {
    const { agent, tutorId } = await registerTutor(app, { timezone: 'UTC' });
    await linkTelegram(agent, app, '424204');
    const student = await createStudent(agent);
    const now = new Date('2026-08-15T12:00:00.000Z');
    const lessonId = await insertLesson({
      tutorId,
      studentId: student.id,
      startUtc: new Date('2026-08-15T12:20:00.000Z'),
    });

    await markRemindersSent([{ telegramUserId: 424204, kind: 'lesson', entityId: lessonId }]);
    expect(await listDueReminders(now)).toEqual([]);
  });

  it('skips tutor lessons when notifications are disabled', async () => {
    const { agent, tutorId } = await registerTutor(app, { timezone: 'UTC' });
    await linkTelegram(agent, app, '424205');
    await agent.patch('/api/auth/me').send({ telegramNotify: { enabled: false } }).expect(200);
    const student = await createStudent(agent);
    const now = new Date('2026-08-15T12:00:00.000Z');
    await insertLesson({
      tutorId,
      studentId: student.id,
      startUtc: new Date('2026-08-15T12:20:00.000Z'),
    });

    expect(await listDueReminders(now)).toEqual([]);
  });

  it('skips tutor lessons when lessons flag is off', async () => {
    const { agent, tutorId } = await registerTutor(app, { timezone: 'UTC' });
    await linkTelegram(agent, app, '424206');
    await agent.patch('/api/auth/me').send({ telegramNotify: { lessons: false } }).expect(200);
    const student = await createStudent(agent);
    const now = new Date('2026-08-15T12:00:00.000Z');
    await insertLesson({
      tutorId,
      studentId: student.id,
      startUtc: new Date('2026-08-15T12:20:00.000Z'),
    });

    expect(await listDueReminders(now)).toEqual([]);
  });

  it('uses tutor leadMinutes for the window', async () => {
    const { agent, tutorId } = await registerTutor(app, { timezone: 'UTC' });
    await linkTelegram(agent, app, '424207');
    await agent.patch('/api/auth/me').send({ telegramNotify: { leadMinutes: 15 } }).expect(200);
    const student = await createStudent(agent);
    const now = new Date('2026-08-15T12:00:00.000Z');
    const insideId = await insertLesson({
      tutorId,
      studentId: student.id,
      startUtc: new Date('2026-08-15T12:12:00.000Z'),
    });
    await insertLesson({
      tutorId,
      studentId: student.id,
      startUtc: new Date('2026-08-15T12:25:00.000Z'),
    });

    const reminders = await listDueReminders(now);
    expect(reminders).toHaveLength(1);
    expect(reminders[0]?.lesson?.id).toBe(insideId);
    expect(reminders[0]?.leadMinutes).toBe(15);
  });

  it('skips cancelled lessons', async () => {
    const { agent, tutorId } = await registerTutor(app, { timezone: 'UTC' });
    await linkTelegram(agent, app, '424208');
    const student = await createStudent(agent);
    const now = new Date('2026-08-15T12:00:00.000Z');
    await insertLesson({
      tutorId,
      studentId: student.id,
      startUtc: new Date('2026-08-15T12:20:00.000Z'),
      status: 'cancelled',
    });

    expect(await listDueReminders(now)).toEqual([]);
  });

  it('returns personal events when opted in', async () => {
    const { agent, tutorId } = await registerTutor(app, { timezone: 'UTC' });
    await linkTelegram(agent, app, '424209');
    await agent.patch('/api/auth/me').send({ telegramNotify: { personal: true } }).expect(200);
    const groups = await ensureDefaultPersonalEventGroups(tutorId);
    const workGroup = groups.find((g) => g.name === 'Работа')!;
    const now = new Date('2026-08-15T12:00:00.000Z');
    const startUtc = new Date('2026-08-15T12:20:00.000Z');

    const inserted = await query<{ id: string }>(
      `INSERT INTO personal_events (tutor_id, group_id, title, start_utc, duration_min)
       VALUES ($1, $2, $3, $4, 60)
       RETURNING id`,
      [tutorId, workGroup.id, 'Встреча', startUtc.toISOString()],
    );

    const reminders = await listDueReminders(now);
    expect(reminders).toHaveLength(1);
    expect(reminders[0]).toMatchObject({
      kind: 'personal',
      telegramUserId: 424209,
      role: 'tutor',
      event: {
        id: inserted.rows[0]!.id,
        title: 'Встреча',
        groupName: 'Работа',
      },
    });
  });

  it('filters personal events by personalGroupIds', async () => {
    const { agent, tutorId } = await registerTutor(app, { timezone: 'UTC' });
    await linkTelegram(agent, app, '424210');
    const groups = await ensureDefaultPersonalEventGroups(tutorId);
    const workGroup = groups.find((g) => g.name === 'Работа')!;
    const familyGroup = groups.find((g) => g.name === 'Семья')!;
    await agent
      .patch('/api/auth/me')
      .send({ telegramNotify: { personal: true, personalGroupIds: [workGroup.id] } })
      .expect(200);

    const now = new Date('2026-08-15T12:00:00.000Z');
    const startUtc = new Date('2026-08-15T12:20:00.000Z');
    await query(
      `INSERT INTO personal_events (tutor_id, group_id, title, start_utc, duration_min)
       VALUES ($1, $2, $3, $4, 60), ($1, $5, $6, $4, 60)`,
      [tutorId, workGroup.id, 'Work call', startUtc.toISOString(), familyGroup.id, 'Family'],
    );

    const reminders = await listDueReminders(now);
    expect(reminders).toHaveLength(1);
    expect(reminders[0]?.event?.title).toBe('Work call');
  });

  it('returns a student reminder independently of tutor notify flags', async () => {
    const { agent, tutorId } = await registerTutor(app, { timezone: 'Europe/Moscow' });
    await agent.patch('/api/auth/me').send({ telegramNotify: { enabled: false } }).expect(200);
    const student = await agent
      .post('/api/students')
      .send({
        name: 'Student One',
        hue: 200,
        currency: 'EUR',
        prepaid: 0,
        debt: 0,
        tz: 'Asia/Tokyo',
        telegramUsername: 'stu_due_1',
        meetUrl: 'https://meet.google.com/stu-dent-link',
      })
      .expect(201);

    await request(app)
      .post('/api/bot/student/register')
      .set('Authorization', `Bearer ${botToken()}`)
      .send({ telegramUserId: '9001', telegramUsername: 'stu_due_1' })
      .expect(200);

    const now = new Date('2026-08-15T12:00:00.000Z');
    const lessonId = await insertLesson({
      tutorId,
      studentId: student.body.id,
      startUtc: new Date('2026-08-15T12:20:00.000Z'),
    });

    const reminders = await listDueReminders(now);
    expect(reminders).toHaveLength(1);
    expect(reminders[0]).toMatchObject({
      kind: 'lesson',
      telegramUserId: 9001,
      role: 'student',
      timezone: 'Asia/Tokyo',
      leadMinutes: 30,
      silent: false,
      lesson: { id: lessonId, meetUrl: 'https://meet.google.com/stu-dent-link' },
    });
  });

  it('queues created notices with the student zone while keeping the tutor zone for the tutor', async () => {
    const { agent } = await registerTutor(app, { timezone: 'Europe/Moscow' });
    await linkTelegram(agent, app, '424401');
    const student = await agent
      .post('/api/students')
      .send({
        name: 'Tokyo Student',
        hue: 200,
        currency: 'EUR',
        prepaid: 0,
        debt: 0,
        tz: 'Asia/Tokyo',
        telegramUsername: 'stu_tz_created',
        meetUrl: 'https://meet.google.com/stu-tz',
      })
      .expect(201);

    await request(app)
      .post('/api/bot/student/register')
      .set('Authorization', `Bearer ${botToken()}`)
      .send({ telegramUserId: '9010', telegramUsername: 'stu_tz_created' })
      .expect(200);

    const startUtc = new Date(Date.now() + 2 * 3600_000).toISOString();
    const lesson = await agent
      .post('/api/lessons')
      .send({ studentId: student.body.id, startUtc, durationMin: 60 })
      .expect(201);

    const reminders = (await listDueReminders(new Date())).filter((r) => r.kind === 'created');
    expect(reminders).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          role: 'tutor',
          telegramUserId: 424401,
          timezone: 'Europe/Moscow',
          created: expect.objectContaining({ lessonId: lesson.body.id }),
        }),
        expect.objectContaining({
          role: 'student',
          telegramUserId: 9010,
          timezone: 'Asia/Tokyo',
          created: expect.objectContaining({ lessonId: lesson.body.id }),
        }),
      ]),
    );
  });

  it('GET /api/bot/reminders/due then POST /sent hides the reminder', async () => {
    const { agent, tutorId } = await registerTutor(app, { timezone: 'UTC' });
    await linkTelegram(agent, app, '424211');
    const student = await createStudent(agent);
    const start = new Date();
    start.setUTCMinutes(start.getUTCMinutes() + 20, 0, 0);
    const lessonId = await insertLesson({
      tutorId,
      studentId: student.id,
      startUtc: start,
    });

    const due = await request(app)
      .get('/api/bot/reminders/due')
      .set('Authorization', `Bearer ${botToken()}`)
      .expect(200);
    expect(due.body.reminders).toHaveLength(1);
    expect(due.body.reminders[0].lesson.id).toBe(lessonId);

    await request(app)
      .post('/api/bot/reminders/sent')
      .set('Authorization', `Bearer ${botToken()}`)
      .send({
        reminders: [{ telegramUserId: 424211, kind: 'lesson', entityId: lessonId }],
      })
      .expect(204);

    const again = await request(app)
      .get('/api/bot/reminders/due')
      .set('Authorization', `Bearer ${botToken()}`)
      .expect(200);
    expect(again.body.reminders).toEqual([]);
  });

  it('reschedules unpaid completed lesson into the lead window and returns a due reminder', async () => {
    const { agent } = await registerTutor(app, { timezone: 'UTC' });
    await linkTelegram(agent, app, '424301');
    const student = await createStudent(agent);
    const pastStart = new Date(Date.now() - 2 * 3_600_000).toISOString();
    const lesson = await agent
      .post('/api/lessons')
      .send({ studentId: student.id, startUtc: pastStart, durationMin: 60 })
      .expect(201);

    const from = new Date(Date.now() - 7 * 86_400_000).toISOString();
    const to = new Date(Date.now() + 7 * 86_400_000).toISOString();
    const listed = await agent.get('/api/lessons').query({ from, to }).expect(200);
    expect(listed.body[0].status).toBe('completed');
    expect(listed.body[0].paid).toBe(false);

    await markRemindersSent([
      { telegramUserId: 424301, kind: 'lesson', entityId: lesson.body.id },
    ]);

    const futureStart = new Date(Date.now() + 20 * 60_000).toISOString();
    const patched = await agent
      .patch(`/api/lessons/${lesson.body.id}`)
      .send({ startUtc: futureStart, restoreBalance: true })
      .expect(200);
    expect(patched.body.status).toBe('planned');

    const reminders = await listDueReminders(new Date());
    const lessonReminders = reminders.filter((r) => r.kind === 'lesson');
    const reschedules = reminders.filter((r) => r.kind === 'reschedule');
    expect(lessonReminders).toEqual([]);
    expect(reschedules).toHaveLength(1);
    expect(reschedules[0]).toMatchObject({
      kind: 'reschedule',
      telegramUserId: 424301,
      role: 'tutor',
      reschedule: {
        lessonId: lesson.body.id,
        charged: false,
        meetUrl: 'https://meet.google.com/abc-defg-hij',
      },
    });
    expect(reschedules[0]?.reschedule?.fromStartUtc).toBe(listed.body[0].startUtc);
    expect(reschedules[0]?.reschedule?.toStartUtc).toBe(patched.body.startUtc);
  });

  it('treats a reschedule inside 30 minutes as the lesson reminder', async () => {
    const { agent } = await registerTutor(app, { timezone: 'UTC' });
    await linkTelegram(agent, app, '424302');
    const student = await createStudent(agent);
    const startUtc = new Date(Date.now() + 15 * 60_000).toISOString();
    const lesson = await agent
      .post('/api/lessons')
      .send({ studentId: student.id, startUtc, durationMin: 60 })
      .expect(201);

    const created = (await listDueReminders(new Date())).filter((r) => r.kind === 'created');
    expect(created).toHaveLength(1);
    await markRemindersSent([
      { telegramUserId: 424302, kind: 'created', entityId: created[0]!.created!.id },
    ]);
    expect(await listDueReminders(new Date())).toEqual([]);

    const movedStart = new Date(Date.now() + 25 * 60_000).toISOString();
    await agent
      .patch(`/api/lessons/${lesson.body.id}`)
      .send({ startUtc: movedStart })
      .expect(200);

    const reminders = await listDueReminders(new Date());
    expect(reminders.filter((r) => r.kind === 'lesson')).toEqual([]);
    expect(reminders.filter((r) => r.kind === 'reschedule')).toHaveLength(1);
    expect(reminders.filter((r) => r.kind === 'reschedule')[0]?.reschedule).toMatchObject({
      lessonId: lesson.body.id,
      meetUrl: 'https://meet.google.com/abc-defg-hij',
    });
  });

  it('still returns a lesson reminder after a reschedule outside the 30-minute join window', async () => {
    const { agent } = await registerTutor(app, { timezone: 'UTC' });
    await linkTelegram(agent, app, '424307');
    await agent.patch('/api/auth/me').send({ telegramNotify: { leadMinutes: 60 } }).expect(200);
    const student = await createStudent(agent);
    const startUtc = new Date(Date.now() + 50 * 60_000).toISOString();
    const lesson = await agent
      .post('/api/lessons')
      .send({ studentId: student.id, startUtc, durationMin: 60 })
      .expect(201);

    const created = (await listDueReminders(new Date())).filter((r) => r.kind === 'created');
    expect(created).toHaveLength(1);
    await markRemindersSent([
      { telegramUserId: 424307, kind: 'created', entityId: created[0]!.created!.id },
    ]);
    expect(await listDueReminders(new Date())).toEqual([]);

    const movedStart = new Date(Date.now() + 45 * 60_000).toISOString();
    await agent.patch(`/api/lessons/${lesson.body.id}`).send({ startUtc: movedStart }).expect(200);

    const reminders = await listDueReminders(new Date());
    expect(reminders.filter((r) => r.kind === 'lesson')).toHaveLength(1);
    expect(reminders.filter((r) => r.kind === 'lesson')[0]?.lesson?.id).toBe(lesson.body.id);
    expect(reminders.filter((r) => r.kind === 'reschedule')[0]?.reschedule).toMatchObject({
      lessonId: lesson.body.id,
      meetUrl: null,
    });
  });

  it('returns a personal reminder again after startUtc changes', async () => {
    const { agent } = await registerTutor(app, { timezone: 'UTC' });
    await linkTelegram(agent, app, '424303');
    await agent.patch('/api/auth/me').send({ telegramNotify: { personal: true } }).expect(200);
    const groups = await agent.get('/api/personal-event-groups').expect(200);
    const workGroup = groups.body.find((g: { name: string }) => g.name === 'Работа');
    expect(workGroup).toBeTruthy();

    const startUtc = new Date(Date.now() + 15 * 60_000).toISOString();
    const created = await agent
      .post('/api/personal-events')
      .send({
        groupId: workGroup.id,
        title: 'Call',
        startUtc,
        durationMin: 60,
      })
      .expect(201);

    await markRemindersSent([
      { telegramUserId: 424303, kind: 'personal', entityId: created.body.id },
    ]);
    expect(await listDueReminders(new Date())).toEqual([]);

    const movedStart = new Date(Date.now() + 25 * 60_000).toISOString();
    await agent
      .patch(`/api/personal-events/${created.body.id}`)
      .send({ startUtc: movedStart })
      .expect(200);

    const reminders = await listDueReminders(new Date());
    expect(reminders.filter((r) => r.kind === 'personal')).toHaveLength(1);
    expect(reminders.filter((r) => r.kind === 'personal')[0]?.event?.id).toBe(created.body.id);
  });

  it('queues a tutor reschedule notice without charge for a future move', async () => {
    const { agent } = await registerTutor(app, { timezone: 'UTC' });
    await linkTelegram(agent, app, '424304');
    const student = await createStudent(agent);
    const fromStart = new Date(Date.now() + 2 * 3_600_000).toISOString();
    const lesson = await agent
      .post('/api/lessons')
      .send({ studentId: student.id, startUtc: fromStart, durationMin: 60 })
      .expect(201);

    const toStart = new Date(Date.now() + 5 * 3_600_000).toISOString();
    const patched = await agent
      .patch(`/api/lessons/${lesson.body.id}`)
      .send({ startUtc: toStart })
      .expect(200);

    const reminders = await listDueReminders(new Date());
    const reschedules = reminders.filter((r) => r.kind === 'reschedule');
    expect(reschedules).toHaveLength(1);
    expect(reschedules[0]).toMatchObject({
      kind: 'reschedule',
      telegramUserId: 424304,
      role: 'tutor',
      silent: false,
      reschedule: {
        lessonId: lesson.body.id,
        fromStartUtc: lesson.body.startUtc,
        toStartUtc: patched.body.startUtc,
        studentName: 'Leo',
        charged: false,
        meetUrl: null,
      },
    });
  });

  it('marks a charged past lesson reschedule as со списанием when charge is kept', async () => {
    const { agent } = await registerTutor(app, { timezone: 'UTC' });
    await linkTelegram(agent, app, '424305');
    const student = await agent
      .post('/api/students')
      .send({ name: 'Leo', prepaid: 0, debt: 0, rate: 20, currency: 'EUR' })
      .expect(201);
    const pastStart = new Date(Date.now() - 2 * 3_600_000).toISOString();
    const lesson = await agent
      .post('/api/lessons')
      .send({ studentId: student.body.id, startUtc: pastStart, durationMin: 60 })
      .expect(201);

    const from = new Date(Date.now() - 7 * 86_400_000).toISOString();
    const to = new Date(Date.now() + 7 * 86_400_000).toISOString();
    const listed = await agent.get('/api/lessons').query({ from, to }).expect(200);
    expect(listed.body[0].status).toBe('completed');
    expect(listed.body[0].balanceCharged).toBe(true);

    const stillPast = new Date(Date.now() - 3_600_000).toISOString();
    const patched = await agent
      .patch(`/api/lessons/${lesson.body.id}`)
      .send({ startUtc: stillPast })
      .expect(200);
    expect(patched.body.status).toBe('completed');
    expect(patched.body.balanceCharged).toBe(true);

    const reschedules = (await listDueReminders(new Date())).filter((r) => r.kind === 'reschedule');
    expect(reschedules).toHaveLength(1);
    expect(reschedules[0]?.reschedule).toMatchObject({
      lessonId: lesson.body.id,
      charged: true,
    });
  });

  it('notifies a linked student about a reschedule even if tutor notify is off', async () => {
    const { agent } = await registerTutor(app, { timezone: 'UTC' });
    await agent.patch('/api/auth/me').send({ telegramNotify: { enabled: false } }).expect(200);
    const student = await agent
      .post('/api/students')
      .send({
        name: 'Student One',
        hue: 200,
        currency: 'EUR',
        prepaid: 0,
        debt: 0,
        telegramUsername: 'stu_move_1',
      })
      .expect(201);

    await request(app)
      .post('/api/bot/student/register')
      .set('Authorization', `Bearer ${botToken()}`)
      .send({ telegramUserId: '9002', telegramUsername: 'stu_move_1' })
      .expect(200);

    const fromStart = new Date(Date.now() + 2 * 3_600_000).toISOString();
    const lesson = await agent
      .post('/api/lessons')
      .send({ studentId: student.body.id, startUtc: fromStart, durationMin: 60 })
      .expect(201);

    const toStart = new Date(Date.now() + 4 * 3_600_000).toISOString();
    await agent.patch(`/api/lessons/${lesson.body.id}`).send({ startUtc: toStart }).expect(200);

    const reminders = await listDueReminders(new Date());
    expect(reminders.filter((r) => r.kind === 'reschedule')).toEqual([
      expect.objectContaining({
        kind: 'reschedule',
        telegramUserId: 9002,
        role: 'student',
        silent: false,
        reschedule: expect.objectContaining({
          lessonId: lesson.body.id,
          charged: false,
        }),
      }),
    ]);
  });

  it('GET /api/bot/reminders/due then POST /sent hides a reschedule notice', async () => {
    const { agent } = await registerTutor(app, { timezone: 'UTC' });
    await linkTelegram(agent, app, '424306');
    const student = await createStudent(agent);
    const fromStart = new Date(Date.now() + 2 * 3_600_000).toISOString();
    const lesson = await agent
      .post('/api/lessons')
      .send({ studentId: student.id, startUtc: fromStart, durationMin: 60 })
      .expect(201);

    const toStart = new Date(Date.now() + 4 * 3_600_000).toISOString();
    await agent.patch(`/api/lessons/${lesson.body.id}`).send({ startUtc: toStart }).expect(200);

    const due = await request(app)
      .get('/api/bot/reminders/due')
      .set('Authorization', `Bearer ${botToken()}`)
      .expect(200);
    const notice = due.body.reminders.find((r: { kind: string }) => r.kind === 'reschedule');
    expect(notice?.reschedule.lessonId).toBe(lesson.body.id);

    await request(app)
      .post('/api/bot/reminders/sent')
      .set('Authorization', `Bearer ${botToken()}`)
      .send({
        reminders: [
          { telegramUserId: 424306, kind: 'reschedule', entityId: notice.reschedule.id },
        ],
      })
      .expect(204);

    const again = await request(app)
      .get('/api/bot/reminders/due')
      .set('Authorization', `Bearer ${botToken()}`)
      .expect(200);
    expect(again.body.reminders.filter((r: { kind: string }) => r.kind === 'reschedule')).toEqual(
      [],
    );
  });

  it('queues a series reschedule notice with the remaining weekday pattern', async () => {
    const { agent } = await registerTutor(app, { timezone: 'UTC' });
    await linkTelegram(agent, app, '424308');
    const student = await createStudent(agent);

    await agent
      .post('/api/recurring-schedules')
      .send({
        studentId: student.id,
        weekdays: [0, 3],
        startMinutes: 360,
        academicUnits: 1,
        startDate: '2030-06-03',
        endDate: '2030-06-27',
      })
      .expect(201);

    const listed = await agent
      .get('/api/lessons')
      .query({ from: '2030-06-01T00:00:00.000Z', to: '2030-07-01T00:00:00.000Z' })
      .expect(200);
    const thursday = listed.body.find(
      (lesson: { startUtc: string }) => lesson.startUtc === '2030-06-06T06:00:00.000Z',
    );
    expect(thursday).toBeDefined();

    await agent
      .patch(`/api/lessons/${thursday.id}`)
      .send({ startUtc: '2030-06-06T07:00:00.000Z', moveSeries: true })
      .expect(200);

    const reschedules = (await listDueReminders(new Date())).filter((r) => r.kind === 'reschedule');
    expect(reschedules).toHaveLength(1);
    expect(reschedules[0]).toMatchObject({
      kind: 'reschedule',
      telegramUserId: 424308,
      role: 'tutor',
      reschedule: {
        lessonId: thursday.id,
        fromStartUtc: thursday.startUtc,
        toStartUtc: '2030-06-06T07:00:00.000Z',
        meetUrl: null,
        series: [
          { weekdays: [0], startMinutes: 360 },
          { weekdays: [3], startMinutes: 420 },
        ],
      },
    });
  });

  it('merges remaining same-time series days after a weekday-only series move', async () => {
    const { agent } = await registerTutor(app, { timezone: 'UTC' });
    await linkTelegram(agent, app, '424309');
    const student = await createStudent(agent);

    await agent
      .post('/api/recurring-schedules')
      .send({
        studentId: student.id,
        weekdays: [0, 3],
        startMinutes: 360,
        academicUnits: 1,
        startDate: '2030-06-03',
        endDate: '2030-06-27',
      })
      .expect(201);

    const listed = await agent
      .get('/api/lessons')
      .query({ from: '2030-06-01T00:00:00.000Z', to: '2030-07-01T00:00:00.000Z' })
      .expect(200);
    const monday = listed.body.find(
      (lesson: { startUtc: string }) => lesson.startUtc === '2030-06-03T06:00:00.000Z',
    );
    expect(monday).toBeDefined();

    await agent
      .patch(`/api/lessons/${monday.id}`)
      .send({ startUtc: '2030-06-04T06:00:00.000Z', moveSeries: true })
      .expect(200);

    const reschedules = (await listDueReminders(new Date())).filter((r) => r.kind === 'reschedule');
    expect(reschedules[0]?.reschedule?.series).toEqual([{ weekdays: [1, 3], startMinutes: 360 }]);
  });

  it('queues a tutor created notice for a future one-off lesson', async () => {
    const { agent } = await registerTutor(app, { timezone: 'UTC' });
    await linkTelegram(agent, app, '424310');
    const student = await createStudent(agent);
    const startUtc = new Date(Date.now() + 2 * 3_600_000).toISOString();
    const lesson = await agent
      .post('/api/lessons')
      .send({ studentId: student.id, startUtc, durationMin: 60 })
      .expect(201);

    const created = (await listDueReminders(new Date())).filter((r) => r.kind === 'created');
    expect(created).toHaveLength(1);
    expect(created[0]).toMatchObject({
      kind: 'created',
      telegramUserId: 424310,
      role: 'tutor',
      silent: false,
      created: {
        lessonId: lesson.body.id,
        startUtc: lesson.body.startUtc,
        studentName: 'Leo',
        meetUrl: null,
      },
    });
    expect(created[0]?.created?.id).toBeTruthy();
  });

  it('does not queue a created notice for a past lesson', async () => {
    const { agent } = await registerTutor(app, { timezone: 'UTC' });
    await linkTelegram(agent, app, '424311');
    const student = await createStudent(agent);
    await agent
      .post('/api/lessons')
      .send({
        studentId: student.id,
        startUtc: new Date(Date.now() - 3_600_000).toISOString(),
        durationMin: 60,
      })
      .expect(201);

    expect((await listDueReminders(new Date())).filter((r) => r.kind === 'created')).toEqual([]);
  });

  it('notifies a linked student about a new lesson even if tutor notify is off', async () => {
    const { agent } = await registerTutor(app, { timezone: 'UTC' });
    await agent.patch('/api/auth/me').send({ telegramNotify: { enabled: false } }).expect(200);
    const student = await agent
      .post('/api/students')
      .send({
        name: 'Student One',
        hue: 200,
        currency: 'EUR',
        prepaid: 0,
        debt: 0,
        telegramUsername: 'stu_new_1',
      })
      .expect(201);

    await request(app)
      .post('/api/bot/student/register')
      .set('Authorization', `Bearer ${botToken()}`)
      .send({ telegramUserId: '9003', telegramUsername: 'stu_new_1' })
      .expect(200);

    const startUtc = new Date(Date.now() + 2 * 3_600_000).toISOString();
    const lesson = await agent
      .post('/api/lessons')
      .send({ studentId: student.body.id, startUtc, durationMin: 60 })
      .expect(201);

    expect((await listDueReminders(new Date())).filter((r) => r.kind === 'created')).toEqual([
      expect.objectContaining({
        kind: 'created',
        telegramUserId: 9003,
        role: 'student',
        silent: false,
        created: expect.objectContaining({
          lessonId: lesson.body.id,
        }),
      }),
    ]);
  });

  it('GET /api/bot/reminders/due then POST /sent hides a created notice', async () => {
    const { agent } = await registerTutor(app, { timezone: 'UTC' });
    await linkTelegram(agent, app, '424312');
    const student = await createStudent(agent);
    const startUtc = new Date(Date.now() + 2 * 3_600_000).toISOString();
    const lesson = await agent
      .post('/api/lessons')
      .send({ studentId: student.id, startUtc, durationMin: 60 })
      .expect(201);

    const due = await request(app)
      .get('/api/bot/reminders/due')
      .set('Authorization', `Bearer ${botToken()}`)
      .expect(200);
    const notice = due.body.reminders.find((r: { kind: string }) => r.kind === 'created');
    expect(notice?.created.lessonId).toBe(lesson.body.id);

    await request(app)
      .post('/api/bot/reminders/sent')
      .set('Authorization', `Bearer ${botToken()}`)
      .send({
        reminders: [{ telegramUserId: 424312, kind: 'created', entityId: notice.created.id }],
      })
      .expect(204);

    const again = await request(app)
      .get('/api/bot/reminders/due')
      .set('Authorization', `Bearer ${botToken()}`)
      .expect(200);
    expect(again.body.reminders.filter((r: { kind: string }) => r.kind === 'created')).toEqual([]);
  });

  it('drops a pending created notice when the same lesson is rescheduled', async () => {
    const { agent } = await registerTutor(app, { timezone: 'UTC' });
    await linkTelegram(agent, app, '424313');
    const student = await createStudent(agent);
    const fromStart = new Date(Date.now() + 2 * 3_600_000).toISOString();
    const lesson = await agent
      .post('/api/lessons')
      .send({ studentId: student.id, startUtc: fromStart, durationMin: 60 })
      .expect(201);
    expect((await listDueReminders(new Date())).filter((r) => r.kind === 'created')).toHaveLength(1);

    await agent
      .patch(`/api/lessons/${lesson.body.id}`)
      .send({ startUtc: new Date(Date.now() + 4 * 3_600_000).toISOString() })
      .expect(200);

    const reminders = await listDueReminders(new Date());
    expect(reminders.filter((r) => r.kind === 'created')).toEqual([]);
    expect(reminders.filter((r) => r.kind === 'reschedule')).toHaveLength(1);
  });

  it('queues one created notice with weekday pattern for a new series', async () => {
    const { agent } = await registerTutor(app, { timezone: 'UTC' });
    await linkTelegram(agent, app, '424314');
    const student = await createStudent(agent);

    await agent
      .post('/api/recurring-schedules')
      .send({
        studentId: student.id,
        weekdays: [0, 3],
        startMinutes: 360,
        academicUnits: 1,
        startDate: '2030-06-03',
        endDate: '2030-06-27',
      })
      .expect(201);

    const created = (await listDueReminders(new Date())).filter((r) => r.kind === 'created');
    expect(created).toHaveLength(1);
    expect(created[0]).toMatchObject({
      kind: 'created',
      telegramUserId: 424314,
      role: 'tutor',
      created: {
        startUtc: '2030-06-03T06:00:00.000Z',
        studentName: 'Leo',
        series: [{ weekdays: [0, 3], startMinutes: 360 }],
      },
    });
  });

  it('treats a created lesson inside the lead window as the lesson reminder', async () => {
    const { agent } = await registerTutor(app, { timezone: 'UTC' });
    await linkTelegram(agent, app, '424315');
    const student = await createStudent(agent);
    const startUtc = new Date(Date.now() + 15 * 60_000).toISOString();
    const lesson = await agent
      .post('/api/lessons')
      .send({ studentId: student.id, startUtc, durationMin: 60 })
      .expect(201);

    const reminders = await listDueReminders(new Date());
    expect(reminders.filter((r) => r.kind === 'lesson')).toEqual([]);
    expect(reminders.filter((r) => r.kind === 'created')[0]?.created).toMatchObject({
      lessonId: lesson.body.id,
      meetUrl: 'https://meet.google.com/abc-defg-hij',
    });
  });

  it('queues a tutor deleted notice for a future one-off lesson', async () => {
    const { agent } = await registerTutor(app, { timezone: 'UTC' });
    await linkTelegram(agent, app, '424316');
    const student = await createStudent(agent);
    const startUtc = new Date(Date.now() + 2 * 3_600_000).toISOString();
    const lesson = await agent
      .post('/api/lessons')
      .send({ studentId: student.id, startUtc, durationMin: 60 })
      .expect(201);

    await agent.delete(`/api/lessons/${lesson.body.id}`).expect(204);

    const reminders = await listDueReminders(new Date());
    expect(reminders.filter((r) => r.kind === 'created')).toEqual([]);
    const deleted = reminders.filter((r) => r.kind === 'deleted');
    expect(deleted).toHaveLength(1);
    expect(deleted[0]).toMatchObject({
      kind: 'deleted',
      telegramUserId: 424316,
      role: 'tutor',
      silent: false,
      deleted: {
        lessonId: lesson.body.id,
        startUtc: lesson.body.startUtc,
        studentName: 'Leo',
        charged: false,
      },
    });
    expect(deleted[0]?.deleted).not.toHaveProperty('cancelFollowing');
  });

  it('does not queue a deleted notice for a past lesson', async () => {
    const { agent } = await registerTutor(app, { timezone: 'UTC' });
    await linkTelegram(agent, app, '424317');
    const student = await createStudent(agent);
    const lesson = await agent
      .post('/api/lessons')
      .send({
        studentId: student.id,
        startUtc: new Date(Date.now() - 3_600_000).toISOString(),
        durationMin: 60,
      })
      .expect(201);

    await agent.delete(`/api/lessons/${lesson.body.id}`).expect(204);
    expect((await listDueReminders(new Date())).filter((r) => r.kind === 'deleted')).toEqual([]);
  });

  it('marks a charged past lesson delete as со списанием when charge is kept', async () => {
    const { agent } = await registerTutor(app, { timezone: 'UTC' });
    await linkTelegram(agent, app, '424321');
    const student = await agent
      .post('/api/students')
      .send({ name: 'Leo', prepaid: 0, debt: 0, rate: 20, currency: 'EUR' })
      .expect(201);
    const pastStart = new Date(Date.now() - 2 * 3_600_000).toISOString();
    const lesson = await agent
      .post('/api/lessons')
      .send({ studentId: student.body.id, startUtc: pastStart, durationMin: 60 })
      .expect(201);

    const from = new Date(Date.now() - 7 * 86_400_000).toISOString();
    const to = new Date(Date.now() + 7 * 86_400_000).toISOString();
    const listed = await agent.get('/api/lessons').query({ from, to }).expect(200);
    expect(listed.body[0].status).toBe('completed');
    expect(listed.body[0].balanceCharged).toBe(true);

    await agent.delete(`/api/lessons/${lesson.body.id}`).expect(204);

    const deleted = (await listDueReminders(new Date())).filter((r) => r.kind === 'deleted');
    expect(deleted).toHaveLength(1);
    expect(deleted[0]?.deleted).toMatchObject({
      lessonId: lesson.body.id,
      charged: true,
    });
  });

  it('does not notify a past delete when the charge is refunded', async () => {
    const { agent } = await registerTutor(app, { timezone: 'UTC' });
    await linkTelegram(agent, app, '424322');
    const student = await agent
      .post('/api/students')
      .send({ name: 'Leo', prepaid: 0, debt: 0, rate: 20, currency: 'EUR' })
      .expect(201);
    const pastStart = new Date(Date.now() - 2 * 3_600_000).toISOString();
    const lesson = await agent
      .post('/api/lessons')
      .send({ studentId: student.body.id, startUtc: pastStart, durationMin: 60 })
      .expect(201);

    const from = new Date(Date.now() - 7 * 86_400_000).toISOString();
    const to = new Date(Date.now() + 7 * 86_400_000).toISOString();
    await agent.get('/api/lessons').query({ from, to }).expect(200);

    await agent.delete(`/api/lessons/${lesson.body.id}?restoreBalance=true`).expect(204);
    expect((await listDueReminders(new Date())).filter((r) => r.kind === 'deleted')).toEqual([]);
  });

  it('notifies a linked student about a deleted lesson even if tutor notify is off', async () => {
    const { agent } = await registerTutor(app, { timezone: 'UTC' });
    await agent.patch('/api/auth/me').send({ telegramNotify: { enabled: false } }).expect(200);
    const student = await agent
      .post('/api/students')
      .send({
        name: 'Student One',
        hue: 200,
        currency: 'EUR',
        prepaid: 0,
        debt: 0,
        telegramUsername: 'stu_del_1',
      })
      .expect(201);

    await request(app)
      .post('/api/bot/student/register')
      .set('Authorization', `Bearer ${botToken()}`)
      .send({ telegramUserId: '9004', telegramUsername: 'stu_del_1' })
      .expect(200);

    const startUtc = new Date(Date.now() + 2 * 3_600_000).toISOString();
    const lesson = await agent
      .post('/api/lessons')
      .send({ studentId: student.body.id, startUtc, durationMin: 60 })
      .expect(201);
    await agent.delete(`/api/lessons/${lesson.body.id}`).expect(204);

    expect((await listDueReminders(new Date())).filter((r) => r.kind === 'deleted')).toEqual([
      expect.objectContaining({
        kind: 'deleted',
        telegramUserId: 9004,
        role: 'student',
        silent: false,
        deleted: expect.objectContaining({
          lessonId: lesson.body.id,
        }),
      }),
    ]);
  });

  it('GET /api/bot/reminders/due then POST /sent hides a deleted notice', async () => {
    const { agent } = await registerTutor(app, { timezone: 'UTC' });
    await linkTelegram(agent, app, '424318');
    const student = await createStudent(agent);
    const startUtc = new Date(Date.now() + 2 * 3_600_000).toISOString();
    const lesson = await agent
      .post('/api/lessons')
      .send({ studentId: student.id, startUtc, durationMin: 60 })
      .expect(201);
    await agent.delete(`/api/lessons/${lesson.body.id}`).expect(204);

    const due = await request(app)
      .get('/api/bot/reminders/due')
      .set('Authorization', `Bearer ${botToken()}`)
      .expect(200);
    const notice = due.body.reminders.find((r: { kind: string }) => r.kind === 'deleted');
    expect(notice?.deleted.lessonId).toBe(lesson.body.id);

    await request(app)
      .post('/api/bot/reminders/sent')
      .set('Authorization', `Bearer ${botToken()}`)
      .send({
        reminders: [{ telegramUserId: 424318, kind: 'deleted', entityId: notice.deleted.id }],
      })
      .expect(204);

    const again = await request(app)
      .get('/api/bot/reminders/due')
      .set('Authorization', `Bearer ${botToken()}`)
      .expect(200);
    expect(again.body.reminders.filter((r: { kind: string }) => r.kind === 'deleted')).toEqual([]);
  });

  it('queues one deleted notice for a cancelled series and drops the created notice', async () => {
    const { agent } = await registerTutor(app, { timezone: 'UTC' });
    await linkTelegram(agent, app, '424319');
    const student = await createStudent(agent);

    const createdSchedule = await agent
      .post('/api/recurring-schedules')
      .send({
        studentId: student.id,
        weekdays: [0, 3],
        startMinutes: 360,
        academicUnits: 1,
        startDate: '2030-06-03',
        endDate: '2030-06-27',
      })
      .expect(201);

    const listed = await agent
      .get('/api/lessons')
      .query({ from: '2030-06-01T00:00:00.000Z', to: '2030-07-01T00:00:00.000Z' })
      .expect(200);
    const monday = listed.body.find(
      (lesson: { startUtc: string }) => lesson.startUtc === '2030-06-03T06:00:00.000Z',
    );
    expect(monday).toBeDefined();
    expect((await listDueReminders(new Date())).filter((r) => r.kind === 'created')).toHaveLength(1);

    await agent
      .delete(`/api/recurring-schedules/${createdSchedule.body.id}?fromLessonId=${monday.id}`)
      .expect(204);

    const reminders = await listDueReminders(new Date());
    expect(reminders.filter((r) => r.kind === 'created')).toEqual([]);
    const deleted = reminders.filter((r) => r.kind === 'deleted');
    expect(deleted).toHaveLength(1);
    expect(deleted[0]).toMatchObject({
      kind: 'deleted',
      telegramUserId: 424319,
      role: 'tutor',
      deleted: {
        lessonId: monday.id,
        startUtc: '2030-06-03T06:00:00.000Z',
        studentName: 'Leo',
        charged: false,
        cancelFollowing: true,
      },
    });
  });

  it('deleting one series occurrence does not cancel the following lessons in the notice', async () => {
    const { agent } = await registerTutor(app, { timezone: 'UTC' });
    await linkTelegram(agent, app, '424320');
    const student = await createStudent(agent);

    await agent
      .post('/api/recurring-schedules')
      .send({
        studentId: student.id,
        weekdays: [0],
        startMinutes: 360,
        academicUnits: 1,
        startDate: '2030-06-03',
        endDate: '2030-06-17',
      })
      .expect(201);

    const listed = await agent
      .get('/api/lessons')
      .query({ from: '2030-06-01T00:00:00.000Z', to: '2030-07-01T00:00:00.000Z' })
      .expect(200);
    const monday = listed.body.find(
      (lesson: { startUtc: string }) => lesson.startUtc === '2030-06-10T06:00:00.000Z',
    );
    expect(monday).toBeDefined();

    await agent.delete(`/api/lessons/${monday.id}`).expect(204);

    const deleted = (await listDueReminders(new Date())).filter((r) => r.kind === 'deleted');
    expect(deleted).toHaveLength(1);
    expect(deleted[0]?.deleted).toMatchObject({
      lessonId: monday.id,
      startUtc: '2030-06-10T06:00:00.000Z',
    });
    expect(deleted[0]?.deleted).not.toHaveProperty('cancelFollowing');
  });

  it('does not return outbox rows whose available_at is in the future', async () => {
    const { agent } = await registerTutor(app, { timezone: 'UTC' });
    await linkTelegram(agent, app, '424321');
    const student = await createStudent(agent);
    const startUtc = new Date(Date.now() + 2 * 3_600_000).toISOString();
    await agent
      .post('/api/lessons')
      .send({ studentId: student.id, startUtc, durationMin: 60 })
      .expect(201);

    expect((await listDueReminders(new Date())).filter((r) => r.kind === 'created')).toHaveLength(1);

    await query(
      `UPDATE telegram_notification_outbox SET available_at = now() + interval '10 minutes'`,
    );
    expect((await listDueReminders(new Date())).filter((r) => r.kind === 'created')).toEqual([]);
  });

  it('returns dst notices for tutor and student when student zone transitions', async () => {
    const { agent, tutorId } = await registerTutor(app, {
      timezone: 'Europe/Moscow',
      name: 'Moscow Tutor',
    });
    await linkTelegram(agent, app, '424501');
    const student = await agent
      .post('/api/students')
      .send({
        name: 'Berlin Student',
        hue: 200,
        currency: 'EUR',
        prepaid: 0,
        debt: 0,
        tz: 'Europe/Berlin',
        telegramUsername: 'stu_dst_1',
        meetUrl: 'https://meet.google.com/dst-test',
      })
      .expect(201);

    await request(app)
      .post('/api/bot/student/register')
      .set('Authorization', `Bearer ${botToken()}`)
      .send({ telegramUserId: '9101', telegramUsername: 'stu_dst_1' })
      .expect(200);

    const now = new Date('2026-03-22T12:00:00.000Z');
    await insertLesson({
      tutorId,
      studentId: student.body.id,
      startUtc: new Date('2026-03-30T10:00:00.000Z'),
    });

    const dst = (await listDueReminders(now)).filter((r) => r.kind === 'dst');
    expect(dst).toHaveLength(2);
    expect(dst).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          kind: 'dst',
          telegramUserId: 424501,
          role: 'tutor',
          timezone: 'Europe/Moscow',
          dst: expect.objectContaining({
            zone: 'Europe/Berlin',
            fromOffsetMin: 60,
            toOffsetMin: 120,
            otherPartyName: 'Berlin Student',
            zoneOwner: 'other',
            transitionAt: '2026-03-29T01:00:00.000Z',
          }),
        }),
        expect.objectContaining({
          kind: 'dst',
          telegramUserId: 9101,
          role: 'student',
          timezone: 'Europe/Berlin',
          dst: expect.objectContaining({
            zone: 'Europe/Berlin',
            zoneOwner: 'self',
            otherPartyName: 'Moscow Tutor',
          }),
        }),
      ]),
    );

    await request(app)
      .post('/api/bot/reminders/sent')
      .set('Authorization', `Bearer ${botToken()}`)
      .send({
        reminders: dst.map((r) => ({
          telegramUserId: r.telegramUserId,
          kind: 'dst',
          entityId: r.dst!.id,
        })),
      })
      .expect(204);
    expect((await listDueReminders(now)).filter((r) => r.kind === 'dst')).toEqual([]);
  });

  it('does not return dst notices for Moscow-only zones', async () => {
    const { agent, tutorId } = await registerTutor(app, { timezone: 'Europe/Moscow' });
    await linkTelegram(agent, app, '424502');
    const student = await agent
      .post('/api/students')
      .send({
        name: 'Minsk Student',
        hue: 120,
        currency: 'EUR',
        prepaid: 0,
        debt: 0,
        tz: 'Europe/Moscow',
        meetUrl: 'https://meet.google.com/msk',
      })
      .expect(201);
    const now = new Date('2026-03-22T12:00:00.000Z');
    await insertLesson({
      tutorId,
      studentId: student.body.id,
      startUtc: new Date('2026-03-30T10:00:00.000Z'),
    });
    expect((await listDueReminders(now)).filter((r) => r.kind === 'dst')).toEqual([]);
  });
});
