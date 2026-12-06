/**
 * Ручная правка шлёт prepaid и debt вместе.
 * После неё долг уроков совпадает с кошельком:
 * новые деньги гасят уроки как пополнение, списание без денег аннулирует долг.
 */
import { describe, it, beforeAll, afterAll, beforeEach, expect } from 'vitest';
import type { Express } from 'express';
import { createApp } from '../app.js';
import { setupTestDb, teardownTestDb } from './db.js';
import { registerTutor } from './helpers.js';

const RATE = 40;

type StudentRow = {
  prepaid: number;
  debt: number;
  openLessonDebt: number;
};

type LessonRow = {
  id: string;
  startUtc: string;
  paid: boolean;
  balanceCharged: boolean;
  balancePaidApplied: boolean;
  chargeDebtDelta: number;
};

type TaxRow = { amount: number };

function weekQuery() {
  return {
    from: new Date(Date.now() - 7 * 86_400_000).toISOString(),
    to: new Date(Date.now() + 7 * 86_400_000).toISOString(),
  };
}

function monthKey(date = new Date()): string {
  return `${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(2, '0')}`;
}

describe('manual balance correction vs open lessons', () => {
  let app: Express;

  beforeAll(async () => {
    await setupTestDb();
  });

  beforeEach(async () => {
    await setupTestDb();
    app = await createApp();
  });

  afterAll(async () => {
    await teardownTestDb();
  });

  async function chargedLesson(agent: Awaited<ReturnType<typeof registerTutor>>['agent']) {
    await agent.patch('/api/auth/me').send({ taxDisplayCurrency: 'none' }).expect(200);
    const student = await agent
      .post('/api/students')
      .send({ name: 'Corrected', prepaid: 0, debt: 0, rate: RATE, currency: 'EUR' })
      .expect(201);
    const startUtc = new Date(Date.now() - 2 * 3_600_000).toISOString();
    const created = await agent
      .post('/api/lessons')
      .send({ studentId: student.body.id, startUtc, durationMin: 60 })
      .expect(201);
    await agent.get('/api/lessons').query(weekQuery()).expect(200);
    return { studentId: student.body.id as string, lessonId: created.body.id as string };
  }

  it('zeroing the wallet forgives the lesson debt without leaving it open', async () => {
    const { agent } = await registerTutor(app);
    const { studentId } = await chargedLesson(agent);

    const patched = await agent
      .patch(`/api/students/${studentId}`)
      .send({ prepaid: 0, debt: 0 })
      .expect(200);

    const wallet = (await agent.get('/api/students')).body[0] as StudentRow;
    const lesson = (await agent.get('/api/lessons').query(weekQuery())).body[0] as LessonRow;

    expect(wallet.prepaid).toBe(0);
    expect(wallet.debt).toBe(0);
    expect(lesson.paid).toBe(true);
    expect(lesson.balancePaidApplied).toBe(true);
    expect(lesson.chargeDebtDelta).toBe(0);
    expect(wallet.openLessonDebt).toBe(0);
    expect(patched.body.correction).toMatchObject({
      requestedNet: 0,
      resultNet: 0,
      lessons: [
        expect.objectContaining({
          lessonId: lesson.id,
          effect: 'forgiven',
          closed: true,
          amount: RATE,
        }),
      ],
    });

    const from = new Date(Date.now() - 7 * 86_400_000).toISOString();
    const to = new Date(Date.now() + 86_400_000).toISOString();
    const movements = await agent
      .get('/api/balance-movements')
      .query({ from, to, studentId })
      .expect(200);
    const forgive = movements.body.find(
      (row: { kind: string }) => row.kind === 'lesson_forgive',
    );
    const manual = movements.body.find((row: { kind: string }) => row.kind === 'manual');
    expect(forgive).toMatchObject({
      debtDelta: -RATE,
      prepaidDelta: 0,
      parentMovementId: manual.id,
      lessonId: lesson.id,
    });
    expect(manual).toMatchObject({ prepaidAfter: 0, debtAfter: 0, debtDelta: -RATE });
  });

  it('a forgiven lesson does not become taxable cash when paid is toggled', async () => {
    const { agent } = await registerTutor(app);
    const { studentId, lessonId } = await chargedLesson(agent);

    await agent.patch(`/api/students/${studentId}`).send({ prepaid: 0, debt: 0 }).expect(200);
    await agent.patch(`/api/lessons/${lessonId}`).send({ paid: true }).expect(200);

    let wallet = (await agent.get('/api/students')).body[0] as StudentRow;
    let lesson = (await agent.get('/api/lessons').query(weekQuery())).body[0] as LessonRow;
    expect(lesson.paid).toBe(true);
    expect(lesson.balancePaidApplied).toBe(true);
    expect(wallet.debt).toBe(0);

    const taxes = await agent
      .get(`/api/taxes?month=${monthKey()}&studentId=${studentId}`)
      .expect(200);
    expect((taxes.body as TaxRow[]).map((row) => row.amount)).toEqual([]);

    await agent.patch(`/api/lessons/${lessonId}`).send({ paid: false }).expect(200);
    wallet = (await agent.get('/api/students')).body[0] as StudentRow;
    lesson = (await agent.get('/api/lessons').query(weekQuery())).body[0] as LessonRow;
    expect(lesson.paid).toBe(false);
    expect(wallet.debt).toBe(0);
    expect(wallet.openLessonDebt).toBe(0);
  });

  it('setting prepaid to one lesson settles that lesson the same way a top-up does', async () => {
    const { agent } = await registerTutor(app);
    const { studentId } = await chargedLesson(agent);

    const patched = await agent
      .patch(`/api/students/${studentId}`)
      .send({ prepaid: RATE, debt: 0 })
      .expect(200);
    expect(patched.body.correction).toMatchObject({
      requestedNet: RATE,
      resultNet: 0,
      lessons: [expect.objectContaining({ effect: 'paid', amount: RATE, closed: true })],
    });

    const wallet = (await agent.get('/api/students')).body[0] as StudentRow;
    const lesson = (await agent.get('/api/lessons').query(weekQuery())).body[0] as LessonRow;

    expect(lesson.paid).toBe(true);
    expect(lesson.balancePaidApplied).toBe(true);
    expect(lesson.chargeDebtDelta).toBe(RATE);
    expect(wallet.prepaid).toBe(0);
    expect(wallet.debt).toBe(0);
    expect(wallet.openLessonDebt).toBe(0);

    const taxes = await agent
      .get(`/api/taxes?month=${monthKey()}&studentId=${studentId}`)
      .expect(200);
    expect((taxes.body as TaxRow[]).map((row) => row.amount)).toEqual([RATE]);
  });

  it('cutting two lesson debts down to one closes the oldest lesson', async () => {
    const { agent } = await registerTutor(app);
    await agent.patch('/api/auth/me').send({ taxDisplayCurrency: 'none' }).expect(200);
    const student = await agent
      .post('/api/students')
      .send({ name: 'Two lessons', prepaid: 0, debt: 0, rate: RATE, currency: 'EUR' })
      .expect(201);

    for (let i = 0; i < 2; i++) {
      const startUtc = new Date(Date.now() - (i + 2) * 3_600_000).toISOString();
      await agent
        .post('/api/lessons')
        .send({ studentId: student.body.id, startUtc, durationMin: 60 })
        .expect(201);
    }
    await agent.get('/api/lessons').query(weekQuery()).expect(200);

    await agent
      .patch(`/api/students/${student.body.id}`)
      .send({ prepaid: 0, debt: RATE })
      .expect(200);

    const wallet = (await agent.get('/api/students')).body[0] as StudentRow;
    const lessons = ((await agent.get('/api/lessons').query(weekQuery())).body as LessonRow[]).sort(
      (a, b) => a.startUtc.localeCompare(b.startUtc),
    );

    expect(wallet.prepaid).toBe(0);
    expect(wallet.debt).toBe(RATE);
    expect(wallet.openLessonDebt).toBe(RATE);
    expect(lessons[0]).toMatchObject({
      paid: true,
      balancePaidApplied: true,
      chargeDebtDelta: 0,
    });
    expect(lessons[1]).toMatchObject({
      paid: false,
      balancePaidApplied: false,
      chargeDebtDelta: RATE,
    });
  });
});
