import { describe, it, beforeAll, afterAll, beforeEach, expect } from 'vitest';
import type { Express } from 'express';
import { createApp } from '../app.js';
import { setupTestDb, teardownTestDb } from './db.js';
import { registerTutor } from './helpers.js';
import { periodRange } from '../../../client/src/utils/paymentJournal.js';

describe('balance movements', () => {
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

  it('lists movements after replenish', async () => {
    const { agent } = await registerTutor(app);

    const studentRes = await agent
      .post('/api/students')
      .send({
        name: 'Pay Test',
        hue: 200,
        balanceKind: 'money',
        currency: 'EUR',
        prepaid: 0,
        debt: 0,
        rate: 50,
        isGroup: false,
        members: [],
      })
      .expect(201);
    const studentId = studentRes.body.id as string;

    await agent.patch(`/api/students/${studentId}`).send({ prepaid: 100 }).expect(200);

    const from = new Date(0).toISOString();
    const to = new Date(Date.now() + 86_400_000).toISOString();
    const list = await agent
      .get(
        `/api/balance-movements?from=${encodeURIComponent(from)}&to=${encodeURIComponent(to)}&studentId=${studentId}`,
      )
      .expect(200);

    expect(list.body.length).toBeGreaterThanOrEqual(1);
    expect(list.body.some((m: { kind: string }) => m.kind === 'replenish')).toBe(true);
  });

  it('does not record movements when switching balance kind with converted amounts', async () => {
    const { agent } = await registerTutor(app);

    const studentRes = await agent
      .post('/api/students')
      .send({
        name: 'Kind Switch',
        hue: 210,
        balanceKind: 'lessons',
        prepaid: 5,
        debt: 0,
        rate: 100,
        currency: 'EUR',
        isGroup: false,
        members: [],
      })
      .expect(201);
    const studentId = studentRes.body.id as string;

    await agent
      .patch(`/api/students/${studentId}`)
      .send({ balanceKind: 'money', prepaid: 500, debt: 0 })
      .expect(200);

    await agent
      .patch(`/api/students/${studentId}`)
      .send({ balanceKind: 'lessons', prepaid: 5, debt: 0 })
      .expect(200);

    const from = new Date(0).toISOString();
    const to = new Date(Date.now() + 86_400_000).toISOString();
    const list = await agent
      .get(
        `/api/balance-movements?from=${encodeURIComponent(from)}&to=${encodeURIComponent(to)}&studentId=${studentId}`,
      )
      .expect(200);

    expect(list.body).toHaveLength(0);
  });

  it('excludes archived students from tutor-wide journal', async () => {
    const { agent } = await registerTutor(app);

    const studentRes = await agent
      .post('/api/students')
      .send({ name: 'Archived Pay', balanceKind: 'money', prepaid: 0, debt: 0 })
      .expect(201);
    const studentId = studentRes.body.id as string;

    await agent.patch(`/api/students/${studentId}`).send({ prepaid: 50 }).expect(200);
    await agent.post(`/api/students/${studentId}/archive`).expect(200);

    const from = new Date(0).toISOString();
    const to = new Date(Date.now() + 86_400_000).toISOString();

    const all = await agent
      .get(`/api/balance-movements?from=${encodeURIComponent(from)}&to=${encodeURIComponent(to)}`)
      .expect(200);
    expect(all.body.some((m: { studentId: string }) => m.studentId === studentId)).toBe(false);

    const byStudent = await agent
      .get(
        `/api/balance-movements?from=${encodeURIComponent(from)}&to=${encodeURIComponent(to)}&studentId=${studentId}`,
      )
      .expect(200);
    expect(byStudent.body.some((m: { kind: string }) => m.kind === 'replenish')).toBe(true);
  });

  it('records manual kind for balance correction with prepaid and debt', async () => {
    const { agent } = await registerTutor(app);

    const studentRes = await agent
      .post('/api/students')
      .send({
        name: 'Manual Correct',
        hue: 220,
        balanceKind: 'money',
        currency: 'EUR',
        prepaid: 0,
        debt: 0,
        rate: 50,
        isGroup: false,
        members: [],
      })
      .expect(201);
    const studentId = studentRes.body.id as string;

    await agent
      .patch(`/api/students/${studentId}`)
      .send({ balanceKind: 'money', prepaid: 80, debt: 0 })
      .expect(200);

    const from = new Date(0).toISOString();
    const to = new Date(Date.now() + 86_400_000).toISOString();
    const list = await agent
      .get(
        `/api/balance-movements?from=${encodeURIComponent(from)}&to=${encodeURIComponent(to)}&studentId=${studentId}`,
      )
      .expect(200);

    expect(list.body).toHaveLength(1);
    expect(list.body[0].kind).toBe('manual');
  });

  it('lists family lesson charges for payer and dependent filters', async () => {
    const { agent } = await registerTutor(app);
    const payer = await agent
      .post('/api/students')
      .send({ name: 'Payer', balanceKind: 'lessons', prepaid: 5, debt: 0, rate: 20, currency: 'EUR' })
      .expect(201);
    const child = await agent
      .post('/api/students')
      .send({ name: 'Child', rate: 20, currency: 'EUR', billingStudentId: payer.body.id })
      .expect(201);

    const startUtc = new Date(Date.now() - 2 * 3_600_000).toISOString();
    await agent
      .post('/api/lessons')
      .send({ studentId: child.body.id, startUtc, durationMin: 60 })
      .expect(201);
    await agent.get('/api/lessons').query({
      from: new Date(Date.now() - 7 * 86_400_000).toISOString(),
      to: new Date(Date.now() + 7 * 86_400_000).toISOString(),
    });

    const from = new Date(0).toISOString();
    const to = new Date(Date.now() + 86_400_000).toISOString();
    const q = `from=${encodeURIComponent(from)}&to=${encodeURIComponent(to)}`;

    const byPayer = await agent
      .get(`/api/balance-movements?${q}&studentId=${payer.body.id}`)
      .expect(200);
    expect(
      byPayer.body.some(
        (m: { kind: string; chargedForStudentId: string | null }) =>
          m.kind === 'lesson_charge' && m.chargedForStudentId === child.body.id,
      ),
    ).toBe(true);

    const byChild = await agent
      .get(`/api/balance-movements?${q}&studentId=${child.body.id}`)
      .expect(200);
    expect(
      byChild.body.some(
        (m: { kind: string; chargedForStudentId: string | null }) =>
          m.kind === 'lesson_charge' && m.chargedForStudentId === child.body.id,
      ),
    ).toBe(true);
  });

  it('records payment reversal movement when unmarking a paid lesson', async () => {
    const { agent } = await registerTutor(app);
    const studentRes = await agent
      .post('/api/students')
      .send({ name: 'Unpay Test', balanceKind: 'money', prepaid: 0, debt: 0, rate: 100, currency: 'EUR' })
      .expect(201);
    const studentId = studentRes.body.id as string;

    const startUtc = new Date(Date.now() - 2 * 3_600_000).toISOString();
    const lessonRes = await agent
      .post('/api/lessons')
      .send({ studentId, startUtc, durationMin: 60 })
      .expect(201);
    const lessonId = lessonRes.body.id as string;

    // Auto-complete charges debt +100
    await agent.get('/api/lessons').query({
      from: new Date(Date.now() - 7 * 86_400_000).toISOString(),
      to: new Date(Date.now() + 7 * 86_400_000).toISOString(),
    });

    // Mark paid (-100 debt), then unmark paid (+100 debt)
    await agent.patch(`/api/lessons/${lessonId}`).send({ paid: true }).expect(200);
    await agent.patch(`/api/lessons/${lessonId}`).send({ paid: false }).expect(200);

    const from = new Date(0).toISOString();
    const to = new Date(Date.now() + 86_400_000).toISOString();
    const list = await agent
      .get(`/api/balance-movements?from=${encodeURIComponent(from)}&to=${encodeURIComponent(to)}&studentId=${studentId}`)
      .expect(200);

    const paidMovements = (list.body as Array<{ kind: string; debtDelta: number }>).filter(
      (m) => m.kind === 'lesson_paid',
    );
    expect(paidMovements).toHaveLength(2);
    expect(paidMovements.reduce((sum, m) => sum + m.debtDelta, 0)).toBe(0);
  });

  it('places a top-up on the selected receipt day, not the day it was entered', async () => {
    const { agent } = await registerTutor(app, { timezone: 'Europe/Moscow' });
    const studentRes = await agent
      .post('/api/students')
      .send({
        name: 'Dated top-up',
        balanceKind: 'money',
        currency: 'EUR',
        prepaid: 0,
        debt: 0,
        rate: 50,
      })
      .expect(201);
    const studentId = studentRes.body.id as string;
    await agent
      .patch(`/api/students/${studentId}`)
      .send({ prepaid: 80, receivedOn: '2026-02-10' })
      .expect(200);

    const receiptDay = periodRange(
      'custom',
      'Europe/Moscow',
      { from: '2026-02-10', to: '2026-02-10' },
      new Date('2026-11-25T12:00:00+03:00'),
    );
    const enteredInNovember = periodRange(
      'month',
      'Europe/Moscow',
      undefined,
      new Date('2026-11-25T12:00:00+03:00'),
    );
    expect(new Date(receiptDay.from).getTime()).toBeLessThan(new Date(receiptDay.to).getTime());
    expect(new Date('2026-02-10T12:00:00+03:00').getTime()).toBeGreaterThanOrEqual(
      new Date(receiptDay.from).getTime(),
    );
    expect(new Date('2026-02-10T12:00:00+03:00').getTime()).toBeLessThan(
      new Date(receiptDay.to).getTime(),
    );

    const onReceiptDay = await agent
      .get('/api/balance-movements')
      .query({ from: receiptDay.from, to: receiptDay.to, studentId })
      .expect(200);
    expect(onReceiptDay.body).toEqual([
      expect.objectContaining({
        kind: 'replenish',
        receivedOn: '2026-02-10',
        prepaidDelta: 80,
      }),
    ]);

    const inNovember = await agent
      .get('/api/balance-movements')
      .query({ from: enteredInNovember.from, to: enteredInNovember.to, studentId })
      .expect(200);
    expect(inNovember.body).toEqual([]);

    await agent.patch('/api/auth/me').send({ taxDisplayCurrency: 'none' }).expect(200);

    const taxesFebruary = await agent
      .get('/api/taxes')
      .query({ month: '2026-02', studentId })
      .expect(200);
    expect(taxesFebruary.body).toEqual([
      expect.objectContaining({ replenishmentDate: '2026-02-10', amount: 80 }),
    ]);
    const taxesNovember = await agent
      .get('/api/taxes')
      .query({ month: '2026-11', studentId })
      .expect(200);
    expect(taxesNovember.body).toEqual([]);

    const movementId = taxesFebruary.body[0].movementId as string;
    await agent.patch(`/api/taxes/${movementId}`).send({ receivedOn: '2026-02-20' }).expect(204);

    const afterMove = await agent
      .get('/api/balance-movements')
      .query({ from: receiptDay.from, to: receiptDay.to, studentId })
      .expect(200);
    expect(afterMove.body).toEqual([]);

    const twentieth = periodRange(
      'custom',
      'Europe/Moscow',
      { from: '2026-02-20', to: '2026-02-20' },
      new Date('2026-11-25T12:00:00+03:00'),
    );
    const onNewDay = await agent
      .get('/api/balance-movements')
      .query({ from: twentieth.from, to: twentieth.to, studentId })
      .expect(200);
    expect(onNewDay.body).toEqual([
      expect.objectContaining({ receivedOn: '2026-02-20', prepaidDelta: 80 }),
    ]);
    const taxesMoved = await agent
      .get('/api/taxes')
      .query({ month: '2026-02', studentId })
      .expect(200);
    expect(taxesMoved.body).toEqual([
      expect.objectContaining({ replenishmentDate: '2026-02-20', amount: 80 }),
    ]);
  });
});
