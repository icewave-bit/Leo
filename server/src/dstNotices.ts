import { query } from './db.js';
import {
  DST_LESSON_HORIZON_AFTER_TRANSITION_DAYS,
  DST_NOTICE_LEAD_DAYS,
  dstInAppNoticeKey,
  dstReminderEntityId,
  nextDstTransition,
  type DstTransition,
} from './dstTransitions.js';
import { resolveTimezone } from './scheduleSlots.js';

const MS_PER_DAY = 24 * 60 * 60 * 1000;

export type DstPairRow = {
  tutor_id: string;
  tutor_name: string;
  tutor_timezone: string;
  tutor_telegram_user_id: string | null;
  tutor_notify_enabled: boolean;
  tutor_notify_silent: boolean;
  student_id: string;
  student_name: string;
  student_tz: string | null;
  student_telegram_user_id: string | null;
  earliest_start: Date;
};

export type DueDstChange = {
  id: string;
  transitionAt: string;
  zone: string;
  fromOffsetMin: number;
  toOffsetMin: number;
  otherPartyName: string;
  zoneOwner: 'self' | 'other';
};

/** Pairs with a planned lesson in [now, now + lead + horizon]. */
export async function listDstCandidatePairs(now: Date): Promise<DstPairRow[]> {
  const horizonDays = DST_NOTICE_LEAD_DAYS + DST_LESSON_HORIZON_AFTER_TRANSITION_DAYS;
  const result = await query<DstPairRow>(
    `SELECT t.id AS tutor_id,
            t.name AS tutor_name,
            t.timezone AS tutor_timezone,
            t.telegram_user_id::text AS tutor_telegram_user_id,
            t.telegram_notify_enabled AS tutor_notify_enabled,
            t.telegram_notify_silent AS tutor_notify_silent,
            s.id AS student_id,
            s.name AS student_name,
            s.tz AS student_tz,
            s.telegram_user_id::text AS student_telegram_user_id,
            MIN(l.start_utc) AS earliest_start
     FROM lessons l
     JOIN tutors t ON t.id = l.tutor_id
     JOIN students s ON s.id = l.student_id
     WHERE s.archived_at IS NULL
       AND l.status = 'planned'
       AND l.start_utc > $1::timestamptz
       AND l.start_utc <= $1::timestamptz + make_interval(days => $2::int)
     GROUP BY t.id, t.name, t.timezone, t.telegram_user_id, t.telegram_notify_enabled,
              t.telegram_notify_silent, s.id, s.name, s.tz, s.telegram_user_id`,
    [now.toISOString(), horizonDays],
  );
  return result.rows;
}

function pairZones(row: DstPairRow): { tutorTz: string; studentTz: string } {
  const tutorTz = resolveTimezone(row.tutor_timezone, 'UTC');
  const studentTz = resolveTimezone(row.student_tz, tutorTz);
  return { tutorTz, studentTz };
}

function transitionAffectsPair(
  now: Date,
  transition: DstTransition,
  earliestStart: Date,
): boolean {
  const lessonDeadline = transition.at.getTime() + DST_LESSON_HORIZON_AFTER_TRANSITION_DAYS * MS_PER_DAY;
  return earliestStart.getTime() <= lessonDeadline && earliestStart.getTime() > now.getTime();
}

type ZoneHit = {
  zone: string;
  transition: DstTransition;
  zoneOwnerForTutor: 'self' | 'other';
  zoneOwnerForStudent: 'self' | 'other';
};

function zoneHitsForPair(row: DstPairRow, now: Date): ZoneHit[] {
  const { tutorTz, studentTz } = pairZones(row);
  const zones = new Map<string, { ownerTutor: 'self' | 'other'; ownerStudent: 'self' | 'other' }>();
  zones.set(tutorTz, { ownerTutor: 'self', ownerStudent: tutorTz === studentTz ? 'self' : 'other' });
  if (!zones.has(studentTz)) {
    zones.set(studentTz, { ownerTutor: 'other', ownerStudent: 'self' });
  } else if (tutorTz === studentTz) {
    zones.set(studentTz, { ownerTutor: 'self', ownerStudent: 'self' });
  }

  const hits: ZoneHit[] = [];
  for (const [zone, owners] of zones) {
    const transition = nextDstTransition(zone, now, DST_NOTICE_LEAD_DAYS);
    if (!transition) continue;
    if (!transitionAffectsPair(now, transition, row.earliest_start)) continue;
    hits.push({
      zone,
      transition,
      zoneOwnerForTutor: owners.ownerTutor,
      zoneOwnerForStudent: owners.ownerStudent,
    });
  }
  return hits;
}

export type TelegramDstCandidate = {
  telegramUserId: number;
  role: 'tutor' | 'student';
  timezone: string;
  silent: boolean;
  dst: DueDstChange;
};

/** Build telegram DST dues (before sent-reminder filter). */
export function buildTelegramDstCandidates(
  pairs: DstPairRow[],
  now: Date,
): TelegramDstCandidate[] {
  const out: TelegramDstCandidate[] = [];
  const seen = new Set<string>();

  for (const row of pairs) {
    const hits = zoneHitsForPair(row, now);
    const { tutorTz, studentTz } = pairZones(row);

    for (const hit of hits) {
      if (row.tutor_telegram_user_id && row.tutor_notify_enabled) {
        const telegramUserId = Number(row.tutor_telegram_user_id);
        const id = dstReminderEntityId(telegramUserId, hit.zone, hit.transition.at);
        const key = `${telegramUserId}:dst:${id}`;
        if (!seen.has(key)) {
          seen.add(key);
          out.push({
            telegramUserId,
            role: 'tutor',
            timezone: tutorTz,
            silent: row.tutor_notify_silent,
            dst: {
              id,
              transitionAt: hit.transition.at.toISOString(),
              zone: hit.zone,
              fromOffsetMin: hit.transition.fromOffsetMin,
              toOffsetMin: hit.transition.toOffsetMin,
              otherPartyName: row.student_name,
              zoneOwner: hit.zoneOwnerForTutor,
            },
          });
        }
      }

      if (row.student_telegram_user_id) {
        const telegramUserId = Number(row.student_telegram_user_id);
        const id = dstReminderEntityId(telegramUserId, hit.zone, hit.transition.at);
        const key = `${telegramUserId}:dst:${id}`;
        if (!seen.has(key)) {
          seen.add(key);
          out.push({
            telegramUserId,
            role: 'student',
            timezone: studentTz,
            silent: false,
            dst: {
              id,
              transitionAt: hit.transition.at.toISOString(),
              zone: hit.zone,
              fromOffsetMin: hit.transition.fromOffsetMin,
              toOffsetMin: hit.transition.toOffsetMin,
              otherPartyName: row.tutor_name,
              zoneOwner: hit.zoneOwnerForStudent,
            },
          });
        }
      }
    }
  }

  return out;
}

export type InAppDstStudent = { id: string; name: string };
export type InAppDstTransition = {
  zone: string;
  at: string;
  fromOffsetMin: number;
  toOffsetMin: number;
};

export type InAppDstNotice = {
  noticeKey: string;
  transitions: InAppDstTransition[];
  students: InAppDstStudent[];
};

/** Aggregate unread in-app notice for one tutor. */
export async function getUnreadDstNoticeForTutor(
  tutorId: string,
  now: Date = new Date(),
): Promise<InAppDstNotice | null> {
  const pairs = (await listDstCandidatePairs(now)).filter((p) => p.tutor_id === tutorId);
  if (pairs.length === 0) return null;

  const transitionMap = new Map<string, InAppDstTransition>();
  const students = new Map<string, string>();

  for (const row of pairs) {
    const hits = zoneHitsForPair(row, now);
    if (hits.length === 0) continue;
    students.set(row.student_id, row.student_name);
    for (const hit of hits) {
      const key = `${hit.zone}|${hit.transition.at.toISOString()}`;
      if (!transitionMap.has(key)) {
        transitionMap.set(key, {
          zone: hit.zone,
          at: hit.transition.at.toISOString(),
          fromOffsetMin: hit.transition.fromOffsetMin,
          toOffsetMin: hit.transition.toOffsetMin,
        });
      }
    }
  }

  if (transitionMap.size === 0 || students.size === 0) return null;

  const transitions = [...transitionMap.values()].sort((a, b) =>
    a.at.localeCompare(b.at) || a.zone.localeCompare(b.zone),
  );
  const noticeKey = dstInAppNoticeKey(transitions.map((t) => ({ zone: t.zone, at: new Date(t.at) })));

  const read = await query<{ notice_key: string }>(
    `SELECT notice_key FROM tutor_dst_notice_reads
     WHERE tutor_id = $1 AND notice_key = $2`,
    [tutorId, noticeKey],
  );
  if (read.rows.length > 0) return null;

  return {
    noticeKey,
    transitions,
    students: [...students.entries()]
      .map(([id, name]) => ({ id, name }))
      .sort((a, b) => a.name.localeCompare(b.name, 'ru')),
  };
}

export async function markDstNoticeRead(tutorId: string, noticeKey: string): Promise<void> {
  await query(
    `INSERT INTO tutor_dst_notice_reads (tutor_id, notice_key)
     VALUES ($1, $2)
     ON CONFLICT DO NOTHING`,
    [tutorId, noticeKey],
  );
}
