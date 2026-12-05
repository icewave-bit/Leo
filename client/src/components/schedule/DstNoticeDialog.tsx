import { useAtom, useAtomValue, useSetAtom } from 'jotai';
import { api } from '../../api/client';
import { dstNoticeAtom, dstNoticeOpenAtom } from '../../atoms/schedule';
import { ConfirmDialog } from '../ConfirmDialog';

function formatTransitionDate(iso: string, timeZone?: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  try {
    const parts = new Intl.DateTimeFormat('en-GB', {
      timeZone: timeZone || 'UTC',
      day: '2-digit',
      month: '2-digit',
    }).formatToParts(d);
    const dd = parts.find((p) => p.type === 'day')?.value ?? '';
    const mm = parts.find((p) => p.type === 'month')?.value ?? '';
    return `${dd}.${mm}`;
  } catch {
    const dd = String(d.getUTCDate()).padStart(2, '0');
    const mm = String(d.getUTCMonth() + 1).padStart(2, '0');
    return `${dd}.${mm}`;
  }
}

function seasonLabel(fromOffsetMin: number, toOffsetMin: number): 'летнее' | 'зимнее' | null {
  if (toOffsetMin > fromOffsetMin) return 'летнее';
  if (toOffsetMin < fromOffsetMin) return 'зимнее';
  return null;
}

function formatShift(fromOffsetMin: number, toOffsetMin: number): string {
  const deltaH = (toOffsetMin - fromOffsetMin) / 60;
  if (deltaH > 0) return `+${deltaH} ч`;
  if (deltaH < 0) return `−${Math.abs(deltaH)} ч`;
  return '0 ч';
}

function buildDescription(
  transitions: Array<{ zone: string; at: string; fromOffsetMin: number; toOffsetMin: number }>,
): string {
  if (transitions.length === 0) {
    return 'Локальное время у части учеников может сдвинуться — проверьте расписание.';
  }

  const parts = transitions.map((t) => {
    const date = formatTransitionDate(t.at, t.zone);
    const season = seasonLabel(t.fromOffsetMin, t.toOffsetMin);
    const shift = formatShift(t.fromOffsetMin, t.toOffsetMin);
    if (season) {
      return `${date} — переход на ${season} время (${shift})`;
    }
    return `${date} — смена смещения (${shift})`;
  });

  return `${parts.join('. ')}. Локальное время у части учеников может сдвинуться — проверьте расписание.`;
}

export function DstNoticeDialog() {
  const notice = useAtomValue(dstNoticeAtom);
  const [open, setOpen] = useAtom(dstNoticeOpenAtom);
  const setNotice = useSetAtom(dstNoticeAtom);

  if (!notice) return null;

  const transitionLines = notice.transitions.map((t) => {
    const season = seasonLabel(t.fromOffsetMin, t.toOffsetMin);
    const shift = formatShift(t.fromOffsetMin, t.toOffsetMin);
    const seasonBit = season ? `на ${season}` : shift;
    return `${t.zone} · ${formatTransitionDate(t.at, t.zone)} · ${seasonBit} (${shift})`;
  });

  const onUnderstood = () => {
    setOpen(false);
  };

  const onDontShowAgain = () => {
    const key = notice.noticeKey;
    setOpen(false);
    setNotice(null);
    void api.markDstNoticeRead(key).catch(() => {});
  };

  return (
    <ConfirmDialog
      open={open}
      title="Смена часового пояса"
      description={buildDescription(notice.transitions)}
      cancelLabel="Понятно"
      confirmLabel="Больше не показывать"
      onCancel={onUnderstood}
      onConfirm={onDontShowAgain}
    >
      <div className="confirm__balance">
        {transitionLines.length > 0 ? (
          <ul className="dst-notice__list">
            {transitionLines.map((line) => (
              <li key={line}>{line}</li>
            ))}
          </ul>
        ) : null}
        <p className="confirm__balance-note">Затронутые ученики:</p>
        <ul className="dst-notice__list">
          {notice.students.map((s) => (
            <li key={s.id}>{s.name}</li>
          ))}
        </ul>
      </div>
    </ConfirmDialog>
  );
}
