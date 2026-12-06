import { useAtomValue } from 'jotai';
import { useEffect, useId, useRef, useState } from 'react';
import type { BalanceCorrectionReport, BalanceKind } from '../../api/types';
import { tutorAtom, tutorTimezoneAtom } from '../../atoms/auth';
import { studentsAtom } from '../../atoms/schedule';
import { useStudentActions } from '../../hooks/useStudentActions';
import { findBillingPayer, isBillingDependent } from '../../utils/billingStudent';
import {
  lessonsInputToMoney,
  moneyToLessonsInput,
  roundMoney,
} from '../../utils/balanceConvert';
import { fmtBalanceAmount, fmtLessonWhen, fmtMoney, lessonCountLabel } from '../../utils/format';
import type { ViewStudent } from '../../utils/schedule';
import { BalanceKindSeg } from '../BalanceKindSeg';
import { StudentBalance } from '../StudentBalance';
import { BillingPayerLink } from './BillingPayerLink';

export interface BalanceCorrectionDialogProps {
  student: ViewStudent;
  open: boolean;
  onClose: () => void;
  onCorrected?: () => void;
  onOpenStudent?: (studentId: string) => void;
}

function parseSignedNet(raw: string): number | null {
  const trimmed = raw.trim().replace(',', '.');
  if (
    trimmed === '' ||
    trimmed === '-' ||
    trimmed === '+' ||
    trimmed === '.' ||
    trimmed === '-.'
  ) {
    return null;
  }
  const n = Number(trimmed);
  if (!Number.isFinite(n)) return null;
  return n;
}

function CorrectionExplained({
  report,
  currency,
  timezone,
  studentId,
}: {
  report: BalanceCorrectionReport;
  currency: string;
  timezone: string;
  studentId: string;
}) {
  const paid = report.lessons.filter((lesson) => lesson.effect === 'paid');
  const forgiven = report.lessons.filter((lesson) => lesson.effect === 'forgiven');
  const netsDiffer = Math.abs(report.requestedNet - report.resultNet) > 0.009;
  const paidSum = paid.reduce((sum, lesson) => sum + lesson.amount, 0);

  const list = (lessons: BalanceCorrectionReport['lessons']) => (
    <ul className="replenish__effects">
      {lessons.map((lesson) => (
        <li key={lesson.lessonId} className="replenish__effect">
          <span>
            <span className="replenish__effect-when">
              {fmtLessonWhen(lesson.startUtc, timezone)}
            </span>
            {lesson.studentId !== studentId && lesson.studentName
              ? ` · ${lesson.studentName}`
              : ''}
            {!lesson.closed ? ' · остался долг по уроку' : ''}
          </span>
          <span className="tnum">{fmtMoney(lesson.amount, currency)}</span>
        </li>
      ))}
    </ul>
  );

  return (
    <div className="replenish__explain">
      <p className="replenish__preview">
        Вы указали <strong>{fmtMoney(report.requestedNet, currency)}</strong>. На балансе{' '}
        <strong>{fmtMoney(report.resultNet, currency)}</strong>.
      </p>
      {netsDiffer && paid.length > 0 ? (
        <p className="replenish__hint">
          {fmtMoney(paidSum, currency)} из указанной суммы закрыли неоплаченные уроки, поэтому
          баланс стал меньше.
        </p>
      ) : null}
      {paid.length > 0 ? (
        <>
          <p className="replenish__hint">Оплачены из этой суммы:</p>
          {list(paid)}
        </>
      ) : null}
      {forgiven.length > 0 ? (
        <>
          <p className="replenish__hint">
            Долг по этим урокам аннулирован, денег не поступало. Закрытые уроки отмечены оплаченными и
            в налоги не попадают.
          </p>
          {list(forgiven)}
        </>
      ) : null}
    </div>
  );
}

function shownNet(money: number, kind: BalanceKind, rate: number | null): string {
  if (kind === 'lessons') {
    const lessons = moneyToLessonsInput(money, rate);
    return lessons == null ? String(money) : String(lessons);
  }
  return String(roundMoney(money));
}

export function BalanceCorrectionDialog({
  student,
  open,
  onClose,
  onCorrected,
  onOpenStudent,
}: BalanceCorrectionDialogProps) {
  const tutor = useAtomValue(tutorAtom);
  const timezone = useAtomValue(tutorTimezoneAtom);
  const students = useAtomValue(studentsAtom);
  const { correctBalance } = useStudentActions();
  const titleId = useId();
  const inputRef = useRef<HTMLInputElement>(null);
  const [amount, setAmount] = useState('');
  const [kind, setKind] = useState<BalanceKind>('money');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [report, setReport] = useState<BalanceCorrectionReport | null>(null);
  const busy = saving;

  const billingDependent = isBillingDependent(student);
  const billingPayer = billingDependent ? findBillingPayer(students, student) : undefined;
  const readonly = billingDependent;
  const moneyNet = roundMoney(student.prepaid - student.debt);
  const rate = student.rate;

  useEffect(() => {
    if (!open) return;
    const nextKind: BalanceKind =
      tutor?.defaultReplenishBalanceKind === 'lessons' && rate != null && rate > 0
        ? 'lessons'
        : 'money';
    setKind(nextKind);
    setAmount(shownNet(moneyNet, nextKind, rate));
    setError(null);
    setSaving(false);
    if (!readonly) {
      window.setTimeout(() => inputRef.current?.focus(), 0);
    }
  }, [open, student.id, moneyNet, rate, readonly, tutor?.defaultReplenishBalanceKind]);

  useEffect(() => {
    if (!open) setReport(null);
  }, [open, student.id]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !busy) onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, busy, onClose]);

  const parsed = parseSignedNet(amount);
  const moneyParsed =
    parsed == null
      ? null
      : kind === 'lessons'
        ? lessonsInputToMoney(parsed, rate)
        : roundMoney(parsed);
  const changed = moneyParsed != null && moneyParsed !== moneyNet;

  const onKindChange = (next: BalanceKind) => {
    if (readonly || next === kind || saving) return;
    if (next === 'lessons' && !(rate != null && rate > 0)) {
      setError('Чтобы править баланс уроками, укажите ставку ученика');
      return;
    }
    const current = moneyParsed ?? moneyNet;
    setKind(next);
    setAmount(shownNet(current, next, rate));
    setError(null);
  };

  const submit = async () => {
    if (readonly || moneyParsed == null) return;
    if (!changed) {
      onClose();
      return;
    }
    setSaving(true);
    setError(null);
    try {
      const next = await correctBalance(student.id, moneyParsed);
      onCorrected?.();
      if (next && (next.lessons.length > 0 || next.requestedNet !== next.resultNet)) {
        setReport(next);
        setSaving(false);
        return;
      }
      onClose();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Не удалось сохранить баланс');
      setSaving(false);
    }
  };

  const openPayer = (payerId: string) => {
    onClose();
    onOpenStudent?.(payerId);
  };

  if (!open) return null;

  return (
    <div className="confirm-layer replenish-layer" role="presentation">
      <button
        type="button"
        className="confirm-layer__scrim"
        aria-label="Закрыть"
        disabled={busy}
        onClick={onClose}
      />
      <div
        className={'confirm replenish' + (readonly ? ' replenish--readonly' : '')}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
      >
        <header className="replenish__head">
          <h2 id={titleId} className="replenish__title">
            {report ? 'Как применилась корректировка' : 'Корректировка'}
          </h2>
          <p className="replenish__student">{student.name}</p>
        </header>

        {report ? (
          <CorrectionExplained
            report={report}
            currency={student.currency}
            timezone={timezone}
            studentId={student.id}
          />
        ) : readonly ? (
          <div className="replenish__balance">
            <p className="replenish__dependent-debt tnum">
              Долг за уроки:{' '}
              <strong>
                {student.openLessonDebt > 0
                  ? fmtBalanceAmount(
                      student.openLessonDebt,
                      billingPayer?.balanceKind ?? student.balanceKind,
                      billingPayer?.currency ?? student.currency,
                    )
                  : 'нет'}
              </strong>
            </p>
            <p className="replenish__hint">
              Личный баланс не ведётся — уроки списываются с общего счёта.
            </p>
          </div>
        ) : (
          <div className="replenish__balance">
            <StudentBalance student={student} compact />
          </div>
        )}

        {!report && !readonly ? (
          <>
            <BalanceKindSeg value={kind} disabled={busy} onChange={onKindChange} />
            <p className="replenish__hint">
              Отрицательное значение — долг. Уроки сохраняются деньгами по ставке.
            </p>
            <label className="field replenish__field">
              <span className="field__label">
                {kind === 'lessons' ? 'Баланс, уроков' : `Баланс, ${student.currency}`}
              </span>
              <input
                ref={inputRef}
                className="field__control replenish__input"
                type="number"
                step={0.01}
                inputMode="decimal"
                value={amount}
                onChange={(e) => {
                  setAmount(e.target.value);
                  setError(null);
                }}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    void submit();
                  }
                }}
                disabled={busy}
              />
            </label>

            {moneyParsed != null && changed ? (
              <p className="replenish__preview">
                Баланс: {fmtMoney(moneyNet, student.currency)}
                {' → '}
                <strong>{fmtMoney(moneyParsed, student.currency)}</strong>
                {rate != null && rate > 0 ? (
                  <span className="replenish__preview-sub">
                    {' '}
                    (~{lessonCountLabel(moneyParsed / rate)} по ставке)
                  </span>
                ) : null}
              </p>
            ) : null}
          </>
        ) : null}

        {!report && readonly && billingPayer && onOpenStudent ? (
          <BillingPayerLink
            payerId={billingPayer.id}
            payerName={billingPayer.name}
            onOpen={openPayer}
            className="replenish__payer-link"
          />
        ) : null}

        {error ? <p className="replenish__error">{error}</p> : null}

        <div className="confirm__actions replenish__actions">
          {report ? (
            <button type="button" className="btn btn--primary" onClick={onClose}>
              Понятно
            </button>
          ) : (
            <>
              <button type="button" className="btn btn--ghost" onClick={onClose} disabled={busy}>
                {readonly ? 'Закрыть' : 'Отмена'}
              </button>
              {!readonly ? (
                <button
                  type="button"
                  className="btn btn--primary"
                  onClick={() => void submit()}
                  disabled={busy || moneyParsed == null || !changed}
                >
                  {busy ? 'Сохранение…' : 'Сохранить'}
                </button>
              ) : null}
            </>
          )}
        </div>
      </div>
    </div>
  );
}
