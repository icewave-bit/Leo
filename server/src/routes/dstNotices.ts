import { Router } from 'express';
import { z } from 'zod';
import { getUnreadDstNoticeForTutor, markDstNoticeRead } from '../dstNotices.js';
import { requireAuth } from '../middleware/requireAuth.js';
import { validate } from '../validate.js';

export const dstNoticesRouter = Router();

dstNoticesRouter.use(requireAuth);

dstNoticesRouter.get('/', async (req, res, next) => {
  try {
    const notice = await getUnreadDstNoticeForTutor(req.tutorId!);
    res.json({ notice });
  } catch (err) {
    next(err);
  }
});

const readSchema = z.object({
  noticeKey: z.string().min(1).max(128),
});

dstNoticesRouter.post('/read', async (req, res, next) => {
  try {
    const { noticeKey } = validate(readSchema, req.body);
    await markDstNoticeRead(req.tutorId!, noticeKey);
    res.status(204).end();
  } catch (err) {
    next(err);
  }
});
