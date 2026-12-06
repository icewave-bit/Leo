/**
 * Урок в прошлом проведён в долг. Пополнение «уроками» приходит уже деньгами
 * (число уроков × ставка). Долг на уроке тоже в деньгах, поэтому урок закрывается.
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
  balanceKind: 'money' | 'lessons';
  openLessonDebt: number;
};

type LessonRow = {
  id: string;
  paid: boolean;
  balanceCharged: boolean;
  balancePaidApplied: boolean;
  chargeDebtDelta: number;
  status: string;
};

type TaxRow = { amount: number; sourceAmount: number; balanceKind: string };

function weekQuery() {
  return {
    from: new Date(Date.now() - 7 * 86_400_000).toISOString(),
    to: new Date(Date.now() + 7 * 86_400_000).toISOString(),
  };
}

function monthKey(date = new Date()): string {
  return `${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(2, '0')}`;
}

describe('past lesson debt topped up in lessons', () => {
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

  it('settles the past lesson when one lesson is topped up as money', async () => {
    const { agent } = await registerTutor(app);
    await agent.patch('/api/auth/me').send({ taxDisplayCurrency: 'none' }).expect(200);

    const student = await agent
      .post('/api/students')
      .send({
        name: 'Pack debt',
        balanceKind: 'money',
        prepaid: 0,
        debt: 0,
        rate: RATE,
        currency: 'EUR',
      })
      .expect(201);

    const startUtc = new Date(Date.now() - 2 * 3_600_000).toISOString();
    const created = await agent
      .post('/api/lessons')
      .send({ studentId: student.body.id, startUtc, durationMin: 60 })
      .expect(201);

    let lesson = (await agent.get('/api/lessons').query(weekQuery())).body[0] as LessonRow;
    let wallet = (await agent.get('/api/students')).body[0] as StudentRow;

    expect(lesson.status).toBe('completed');
    expect(lesson.paid).toBe(false);
    expect(lesson.chargeDebtDelta).toBe(RATE);
    expect(wallet.debt).toBe(RATE);
    expect(wallet.openLessonDebt).toBe(RATE);

    const rejected = await agent
      .patch(`/api/students/${student.body.id}`)
      .send({ balanceKind: 'lessons', prepaid: 0, debt: 1 })
      .expect(400);
    expect(rejected.body.error.code).toBe('VALIDATION');

    const receivedOn = new Date().toISOString().slice(0, 10);
    await agent
      .patch(`/api/students/${student.body.id}`)
      .send({ prepaid: RATE, receivedOn })
      .expect(200);

    lesson = (await agent.get('/api/lessons').query(weekQuery())).body[0] as LessonRow;
    wallet = (await agent.get('/api/students')).body[0] as StudentRow;

    expect(lesson.paid).toBe(true);
    expect(lesson.balancePaidApplied).toBe(true);
    expect(lesson.chargeDebtDelta).toBe(RATE);
    expect(wallet.balanceKind).toBe('money');
    expect(wallet.prepaid).toBe(0);
    expect(wallet.debt).toBe(0);
    expect(wallet.openLessonDebt).toBe(0);

    await agent.patch(`/api/lessons/${created.body.id}`).send({ paid: false }).expect(200);

    lesson = (await agent.get('/api/lessons').query(weekQuery())).body[0] as LessonRow;
    wallet = (await agent.get('/api/students')).body[0] as StudentRow;

    expect(lesson.paid).toBe(false);
    expect(lesson.balancePaidApplied).toBe(false);
    expect(wallet.prepaid).toBe(0);
    expect(wallet.debt).toBe(RATE);
    expect(wallet.openLessonDebt).toBe(RATE);

    const taxes = await agent
      .get(`/api/taxes?month=${monthKey()}&studentId=${student.body.id}`)
      .expect(200);
    const amounts = (taxes.body as TaxRow[]).map((row) => row.amount).sort((a, b) => a - b);

    expect(amounts).toEqual([RATE]);
  });
});
