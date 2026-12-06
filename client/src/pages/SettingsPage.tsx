import { useAtom, useAtomValue } from 'jotai';
import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import type { BalanceKind, PersonalEventOutline, TaxDisplayCurrency, WeekStartsOn } from '../api/types';
import { api } from '../api/client';
import { tutorAtom } from '../atoms/auth';
import {
  weekStartAtom,
  personalEventGroupsAtom,
  scheduleSlotOverridesAtom,
  vacationsAtom,
} from '../atoms/schedule';
import { themeAtom } from '../atoms/theme';
import { useAppStore } from '../hooks/useAppStore';
import { loadSchedule } from '../state/loadSchedule';
import { weekRangeUtc } from '../utils/schedule';
import { BalanceKindSeg } from '../components/BalanceKindSeg';
import { ConfirmDialog } from '../components/ConfirmDialog';
import { VacationDrawer } from '../components/VacationDrawer';
import { VacationRange } from '../components/VacationRange';
import { useVacationActions } from '../hooks/useVacationActions';
import {
  SETTINGS_CARD_ICONS,
  SettingsCardHeader,
} from '../components/settings/SettingsCardHeader';
import { AppVersionFooter } from '../components/settings/AppVersionFooter';
import { VisibleWeekdaysField } from '../components/settings/VisibleWeekdaysField';
import { PersonalEventGroupsField } from '../components/settings/PersonalEventGroupsField';
import { PersonalEventOutlineField } from '../components/settings/PersonalEventOutlineField';
import { WeekCounterGroupsField } from '../components/settings/WeekCounterGroupsField';
import { DefaultBlockHoursField } from '../components/settings/DefaultBlockHoursField';
import { TelegramConnectField } from '../components/settings/TelegramConnectField';
import { CurrentTimeIndicatorCard } from '../components/settings/CurrentTimeIndicatorCard';
import { TimezoneSelect } from '../components/TimezoneSelect';
import { DrawerSpoiler } from '../components/DrawerSpoiler';
import { ACADEMIC_HOUR_PRESETS, academicHourHint } from '../utils/academicHour';
import { TAX_DISPLAY_OPTIONS, TAX_RATE_PRESETS } from '../utils/taxSettings';
import { coerceAppTimezone } from '../utils/timezones';

export function SettingsPage() {
  const [tutor, setTutor] = useAtom(tutorAtom);
  const [theme, setTheme] = useAtom(themeAtom);
  const [groups, setGroups] = useAtom(personalEventGroupsAtom);
  const [slotOverrides] = useAtom(scheduleSlotOverridesAtom);
  const vacations = useAtomValue(vacationsAtom);
  const [vacationOpen, setVacationOpen] = useState(false);
  const [vacationCancelOpen, setVacationCancelOpen] = useState(false);
  const [vacationCanceling, setVacationCanceling] = useState(false);
  const { returnFromVacation } = useVacationActions();
  const [custom, setCustom] = useState(false);
  const [customMin, setCustomMin] = useState(String(tutor?.academicHourMin ?? 60));
  const [saving, setSaving] = useState(false);
  const [weekSaving, setWeekSaving] = useState(false);
  const [timezoneSaving, setTimezoneSaving] = useState(false);
  const [replenishSaving, setReplenishSaving] = useState(false);
  const [taxSaving, setTaxSaving] = useState(false);
  const [blockSaving, setBlockSaving] = useState(false);
  const [taxRateCustom, setTaxRateCustom] = useState(false);
  const [taxRateDraft, setTaxRateDraft] = useState(String(tutor?.taxRatePercent ?? 10));
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const store = useAppStore();

  useEffect(() => {
    if (!tutor || groups.length > 0) return;
    void api.personalEventGroups().then(setGroups).catch(() => {});
  }, [tutor, groups.length, setGroups]);

  if (!tutor) return null;

  const tutorVacation = vacations.find((v) => v.studentId === null) ?? null;
  const current = tutor.academicHourMin;
  const isPreset = ACADEMIC_HOUR_PRESETS.includes(current as (typeof ACADEMIC_HOUR_PRESETS)[number]);

  const taxRate = tutor.taxRatePercent ?? 10;
  const taxRateIsPreset = TAX_RATE_PRESETS.includes(
    taxRate as (typeof TAX_RATE_PRESETS)[number],
  );

  const save = async (academicHourMin: number) => {
    if (academicHourMin < 15 || academicHourMin > 180) {
      setError('Длина ак. часа: от 15 до 180 минут');
      return;
    }
    setSaving(true);
    setError(null);
    setSaved(false);
    try {
      const { tutor: updated } = await api.patchMe({ academicHourMin });
      setTutor(updated);
      setSaved(true);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Не удалось сохранить');
    } finally {
      setSaving(false);
    }
  };

  const saveDefaultReplenishBalanceKind = async (defaultReplenishBalanceKind: BalanceKind) => {
    if (defaultReplenishBalanceKind === tutor.defaultReplenishBalanceKind) return;
    setReplenishSaving(true);
    setError(null);
    setSaved(false);
    try {
      const { tutor: updated } = await api.patchMe({ defaultReplenishBalanceKind });
      setTutor(updated);
      setSaved(true);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Не удалось сохранить');
    } finally {
      setReplenishSaving(false);
    }
  };

  const saveTaxSettings = async (patch: {
    taxRatePercent?: number;
    taxDisplayCurrency?: TaxDisplayCurrency;
  }) => {
    setTaxSaving(true);
    setError(null);
    setSaved(false);
    try {
      const { tutor: updated } = await api.patchMe(patch);
      setTutor(updated);
      setSaved(true);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Не удалось сохранить');
    } finally {
      setTaxSaving(false);
    }
  };

  const saveTaxRatePercent = async (taxRatePercent: number) => {
    if (taxRatePercent < 0 || taxRatePercent > 100) {
      setError('Ставка налога: от 0 до 100%');
      return;
    }
    if (taxRatePercent === tutor.taxRatePercent) return;
    await saveTaxSettings({ taxRatePercent });
  };

  const saveDefaultBlockHours = async (patch: {
    startMinutes: number;
    endMinutes: number;
  }) => {
    if (
      patch.startMinutes === tutor.defaultBlockStartMinutes &&
      patch.endMinutes === tutor.defaultBlockEndMinutes
    ) {
      return;
    }
    setBlockSaving(true);
    setError(null);
    setSaved(false);
    try {
      const { tutor: updated } = await api.patchMe({
        defaultBlockStartMinutes: patch.startMinutes,
        defaultBlockEndMinutes: patch.endMinutes,
      });
      setTutor(updated);
      setSaved(true);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Не удалось сохранить');
    } finally {
      setBlockSaving(false);
    }
  };

  const outlineSeq = useRef(0);
  const counterSeq = useRef(0);

  const savePersonalEventOutline = async (personalEventOutline: PersonalEventOutline) => {
    const current = store.get(tutorAtom);
    if (!current || personalEventOutline === (current.personalEventOutline ?? 'tab')) return;
    const previous = current.personalEventOutline ?? 'tab';
    const seq = ++outlineSeq.current;
    setError(null);
    setTutor({ ...current, personalEventOutline });
    try {
      await api.patchMe({ personalEventOutline });
    } catch (e) {
      if (outlineSeq.current !== seq) return;
      const latest = store.get(tutorAtom);
      if (latest) setTutor({ ...latest, personalEventOutline: previous });
      setError(e instanceof Error ? e.message : 'Не удалось сохранить');
    }
  };

  const saveWeekCounterGroups = async (weekCounterPersonalGroupIds: string[]) => {
    const current = store.get(tutorAtom);
    if (!current) return;
    const previous = current.weekCounterPersonalGroupIds ?? [];
    if (
      previous.length === weekCounterPersonalGroupIds.length &&
      previous.every((id) => weekCounterPersonalGroupIds.includes(id))
    ) {
      return;
    }
    const seq = ++counterSeq.current;
    setError(null);
    setSaved(false);
    setTutor({ ...current, weekCounterPersonalGroupIds });
    try {
      await api.patchMe({ weekCounterPersonalGroupIds });
      if (counterSeq.current === seq) setSaved(true);
    } catch (e) {
      if (counterSeq.current !== seq) return;
      const latest = store.get(tutorAtom);
      if (latest) setTutor({ ...latest, weekCounterPersonalGroupIds: previous });
      setError(e instanceof Error ? e.message : 'Не удалось сохранить');
    }
  };

  const saveHiddenWeekdays = async (hiddenWeekdays: number[]) => {
    const current = tutor.hiddenWeekdays ?? [];
    if (
      hiddenWeekdays.length === current.length &&
      hiddenWeekdays.every((d, i) => d === current[i])
    ) {
      return;
    }
    const previous = tutor.hiddenWeekdays ?? [];
    setError(null);
    setSaved(false);
    setTutor({ ...tutor, hiddenWeekdays });
    try {
      const { tutor: updated } = await api.patchMe({ hiddenWeekdays });
      setTutor(updated);
      setSaved(true);
    } catch (e) {
      setTutor({ ...tutor, hiddenWeekdays: previous });
      setError(e instanceof Error ? e.message : 'Не удалось сохранить');
    }
  };

  const saveWeekStartsOn = async (weekStartsOn: WeekStartsOn) => {
    if (weekStartsOn === tutor.weekStartsOn) return;
    setWeekSaving(true);
    setError(null);
    setSaved(false);
    try {
      const { tutor: updated } = await api.patchMe({ weekStartsOn });
      setTutor(updated);
      const anchor = store.get(weekStartAtom);
      const { weekStart } = weekRangeUtc(anchor, weekStartsOn, tutor.timezone);
      await loadSchedule(store.get, store.set, { anchor: weekStart, lessonsOnly: true });
      setSaved(true);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Не удалось сохранить');
    } finally {
      setWeekSaving(false);
    }
  };

  const saveTimezone = async (timezone: string) => {
    const next = coerceAppTimezone(timezone);
    if (next === tutor.timezone) return;
    setTimezoneSaving(true);
    setError(null);
    setSaved(false);
    try {
      const { tutor: updated } = await api.patchMe({ timezone: next });
      setTutor(updated);
      const anchor = store.get(weekStartAtom);
      const { weekStart } = weekRangeUtc(anchor, updated.weekStartsOn, updated.timezone);
      await loadSchedule(store.get, store.set, { anchor: weekStart });
      setSaved(true);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Не удалось сохранить');
    } finally {
      setTimezoneSaving(false);
    }
  };

  return (
    <>
    <div className="page">
      <header className="top">
        <div className="top__l">
          <h1 className="top__title">Настройки</h1>
        </div>
      </header>

      <div className="settings-board">
        {error ? <p className="settings-board__error">{error}</p> : null}
        {saved ? <p className="settings-board__ok">Сохранено</p> : null}

        <div className="settings-grid">
          <section className="settings-card">
            <SettingsCardHeader icon={SETTINGS_CARD_ICONS.theme} title="Оформление" />
            <p className="settings-card__desc">
              Светлая, тёмная или как в системе. Рамка личных событий в расписании.
            </p>
            <div className="seg settings-presets">
              <button
                type="button"
                className={'seg__btn' + (theme === 'light' ? ' is-active' : '')}
                onClick={() => setTheme('light')}
              >
                Светлая
              </button>
              <button
                type="button"
                className={'seg__btn' + (theme === 'dark' ? ' is-active' : '')}
                onClick={() => setTheme('dark')}
              >
                Тёмная
              </button>
              <button
                type="button"
                className={'seg__btn' + (theme === 'auto' ? ' is-active' : '')}
                onClick={() => setTheme('auto')}
              >
                Авто
              </button>
            </div>
            <PersonalEventOutlineField
              value={tutor.personalEventOutline ?? 'tab'}
              onChange={(outline) => void savePersonalEventOutline(outline)}
            />
          </section>

          <CurrentTimeIndicatorCard />

          <section className="settings-card">
            <SettingsCardHeader icon={SETTINGS_CARD_ICONS.archive} title="Архив учеников" />
          <p className="settings-card__desc">
            Ученики, отправленные в архив: история уроков и оплат сохраняется, в расписании они не
            отображаются.
          </p>
          <div className="settings-card__foot">
            <Link to="/archive" className="btn btn--ghost btn--sm">
              Открыть архив
            </Link>
          </div>
          </section>

          <section className="settings-card">
            <SettingsCardHeader icon={SETTINGS_CARD_ICONS.log} title="Журнал действий" />
          <p className="settings-card__desc">
            Создание, перенос и удаление уроков и событий, ученики, балансы, настройки и ошибки
            запросов — с датой и фильтрами.
          </p>
          <div className="settings-card__foot">
            <Link to="/log" className="btn btn--ghost btn--sm">
              Открыть журнал
            </Link>
          </div>
          </section>

          <section className="settings-card">
            <SettingsCardHeader icon={SETTINGS_CARD_ICONS.replenish} title="Пополнение баланса" />
          <p className="settings-card__desc">
            В чём удобнее вводить пополнение: уроки или деньги. На счёте всегда сохраняются деньги.
            Уроки пересчитываются по ставке ученика.
          </p>
          <div className="settings-card__seg">
            <BalanceKindSeg
              value={tutor.defaultReplenishBalanceKind ?? 'money'}
              disabled={replenishSaving}
              onChange={(kind) => void saveDefaultReplenishBalanceKind(kind)}
            />
          </div>
          </section>

          <section className="settings-card">
            <SettingsCardHeader icon={SETTINGS_CARD_ICONS.timezone} title="Часовой пояс" />
            <p className="settings-card__desc">
              Календарный день репетитора: налоги, оплаты, «сегодня» в расписании и боте. Новый день
              начинается в полночь этого пояса, не по UTC.
            </p>
            <label className="field">
              <span className="field__label">Пояс</span>
              <TimezoneSelect
                value={tutor.timezone}
                onChange={(tz) => void saveTimezone(tz)}
                disabled={timezoneSaving}
              />
            </label>
          </section>

          <section className="settings-card">
            <SettingsCardHeader icon={SETTINGS_CARD_ICONS.week} title="Начало недели" />
          <p className="settings-card__desc">
            Как отображается неделя в расписании: с понедельника (Европа) или с воскресенья (США).
            От этого же зависит формат дат: dd/mm/yyyy или mm/dd/yyyy.
          </p>
          <div className="seg settings-presets">
            <button
              type="button"
              className={'seg__btn' + (tutor.weekStartsOn === 'monday' ? ' is-active' : '')}
              disabled={weekSaving || replenishSaving}
              onClick={() => void saveWeekStartsOn('monday')}
            >
              Понедельник
            </button>
            <button
              type="button"
              className={'seg__btn' + (tutor.weekStartsOn === 'sunday' ? ' is-active' : '')}
              disabled={weekSaving || replenishSaving}
              onClick={() => void saveWeekStartsOn('sunday')}
            >
              Воскресенье
            </button>
          </div>
          </section>

          <section className="settings-card">
            <SettingsCardHeader icon={SETTINGS_CARD_ICONS.workdays} title="Дни в расписании" />
            <p className="settings-card__desc">
              Отключите выходные или другие нерабочие дни — они исчезнут из календаря. Уроки на скрытых
              днях сохраняются; при необходимости снова включите день здесь.
            </p>
            <VisibleWeekdaysField
              hiddenWeekdays={tutor.hiddenWeekdays ?? []}
              disabled={weekSaving}
              onChange={(hidden) => void saveHiddenWeekdays(hidden)}
            />
          </section>

          <section className="settings-card settings-card--compact">
            <SettingsCardHeader
              icon={SETTINGS_CARD_ICONS.personalGroups}
              title="Группы личных событий"
            />
            <p className="settings-card__desc">
              Группы и цвет личных событий в расписании. У каждой группы своя стандартная
              длительность для новых событий.
            </p>
            <DrawerSpoiler title="Группы" className="settings-groups__spoiler">
              <PersonalEventGroupsField groups={groups} onChange={setGroups} />
            </DrawerSpoiler>
          </section>

          <section className="settings-card settings-card--compact">
            <SettingsCardHeader icon={SETTINGS_CARD_ICONS.week} title="Счётчик недели" />
            <p className="settings-card__desc">
              Панель «Сегодня» в расписании может считать и личные события — по выбранным группам.
            </p>
            <DrawerSpoiler title="Какие группы считать" className="settings-week-counter__spoiler">
              <p className="settings-card__hint">
                Пока ничего не отмечено, считаются только уроки. Уже закончившиеся события входят в
                «проведено», длительность переводится в академические часы.
              </p>
              <WeekCounterGroupsField
                groups={groups}
                selectedIds={tutor.weekCounterPersonalGroupIds ?? []}
                onChange={(ids) => void saveWeekCounterGroups(ids)}
              />
            </DrawerSpoiler>
          </section>

          <section className="settings-card settings-card--compact">
            <SettingsCardHeader
              icon={SETTINGS_CARD_ICONS.workingHours}
              title="Заблокированное время"
            />
            <DefaultBlockHoursField
              startMinutes={tutor.defaultBlockStartMinutes}
              endMinutes={tutor.defaultBlockEndMinutes}
              overrideCount={slotOverrides.length}
              disabled={blockSaving}
              onChange={(patch) => void saveDefaultBlockHours(patch)}
            />
          </section>

          <section className="settings-card">
            <SettingsCardHeader icon={SETTINGS_CARD_ICONS.academic} title="Академический час" />
          <p className="settings-card__desc">
            Сколько минут длится один оплачиваемый час у вас. В расписании уроки
            выбираются как одинарный или двойной ак. час; ставка ученика — за один ак. час,
            без пересчёта по фактическим минутам.
          </p>
          <p className="settings-card__hint">{academicHourHint(current)}</p>

          <div className="seg settings-presets">
            {ACADEMIC_HOUR_PRESETS.map((min) => (
              <button
                key={min}
                type="button"
                className={
                  'seg__btn' + (!custom && current === min ? ' is-active' : '')
                }
                disabled={saving || replenishSaving}
                onClick={() => {
                  setCustom(false);
                  void save(min);
                }}
              >
                {min} мин
              </button>
            ))}
            <button
              type="button"
              className={'seg__btn' + (custom || !isPreset ? ' is-active' : '')}
              disabled={saving || replenishSaving}
              onClick={() => {
                setCustom(true);
                setCustomMin(String(current));
              }}
            >
              Другое
            </button>
          </div>

          {custom || !isPreset ? (
            <form
              className="settings-custom"
              onSubmit={(e) => {
                e.preventDefault();
                void save(Number(customMin));
              }}
            >
              <label className="field">
                <span className="field__label">Минут в ак. часе</span>
                <input
                  className="field__control"
                  type="number"
                  min={15}
                  max={180}
                  value={customMin}
                  onChange={(e) => setCustomMin(e.target.value)}
                  required
                />
              </label>
              <button
                type="submit"
                className="btn btn--primary btn--sm"
                disabled={saving || replenishSaving}
              >
                {saving ? 'Сохранение…' : 'Сохранить'}
              </button>
            </form>
          ) : null}

          </section>

          <section className="settings-card">
            <SettingsCardHeader icon={SETTINGS_CARD_ICONS.taxes} title="Налоги" />
            <p className="settings-card__desc">
              Поведение вкладки «Налоги»: ставка для расчёта суммы налога и перевод пополнений в
              белорусские рубли по курсу НБРБ на дату пополнения.
            </p>

            <DrawerSpoiler title="Параметры налогов" className="settings-taxes__spoiler">
                <p className="settings-card__hint">Ставка налога, %</p>
                <div className="seg settings-presets">
                  {TAX_RATE_PRESETS.map((pct) => (
                    <button
                      key={pct}
                      type="button"
                      className={
                        'seg__btn' + (!taxRateCustom && taxRate === pct ? ' is-active' : '')
                      }
                      disabled={taxSaving || saving || weekSaving || replenishSaving}
                      onClick={() => {
                        setTaxRateCustom(false);
                        void saveTaxRatePercent(pct);
                      }}
                    >
                      {pct}%
                    </button>
                  ))}
                  <button
                    type="button"
                    className={
                      'seg__btn' + (taxRateCustom || !taxRateIsPreset ? ' is-active' : '')
                    }
                    disabled={taxSaving || saving || weekSaving || replenishSaving}
                    onClick={() => {
                      setTaxRateCustom(true);
                      setTaxRateDraft(String(taxRate));
                    }}
                  >
                    Другое
                  </button>
                </div>

                {taxRateCustom || !taxRateIsPreset ? (
                  <form
                    className="settings-custom"
                    onSubmit={(e) => {
                      e.preventDefault();
                      void saveTaxRatePercent(Number(taxRateDraft));
                    }}
                  >
                    <label className="field">
                      <span className="field__label">Процент</span>
                      <input
                        className="field__control"
                        type="number"
                        min={0}
                        max={100}
                        step={0.01}
                        value={taxRateDraft}
                        onChange={(e) => setTaxRateDraft(e.target.value)}
                        required
                      />
                    </label>
                    <button
                      type="submit"
                      className="btn btn--primary btn--sm"
                      disabled={taxSaving || saving || weekSaving || replenishSaving}
                    >
                      {taxSaving ? 'Сохранение…' : 'Сохранить'}
                    </button>
                  </form>
                ) : null}

                <p className="settings-card__hint">Валюта для отображения</p>
                <div className="seg settings-presets">
                  {TAX_DISPLAY_OPTIONS.map((opt) => (
                    <button
                      key={opt.id}
                      type="button"
                      className={
                        'seg__btn' +
                        ((tutor.taxDisplayCurrency ?? 'BYN') === opt.id ? ' is-active' : '')
                      }
                      disabled={taxSaving || saving || weekSaving || replenishSaving}
                      onClick={() => {
                        if ((tutor.taxDisplayCurrency ?? 'BYN') === opt.id) return;
                        void saveTaxSettings({ taxDisplayCurrency: opt.id });
                      }}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
            </DrawerSpoiler>
          </section>

          <section className="settings-card">
            <SettingsCardHeader icon={SETTINGS_CARD_ICONS.telegram} title="Telegram" />
            <TelegramConnectField tutor={tutor} groups={groups} />
          </section>

          <section className="settings-card">
            <SettingsCardHeader icon={SETTINGS_CARD_ICONS.vacation} title="⛄ Снеговичок устал" />
            {tutorVacation ? (
              <VacationRange
                className="settings-card__desc"
                startDate={tutorVacation.startDate}
                endDate={tutorVacation.endDate}
              />
            ) : (
              <p className="settings-card__desc">
                Отпуск преподавателя — уроки учеников и выбранные личные списки снимаются на период.
              </p>
            )}
            <div className={'settings-card__foot' + (tutorVacation ? ' settings-card__foot--split' : '')}>
              <button
                type="button"
                className="btn btn--ghost btn--sm"
                onClick={() => setVacationOpen(true)}
              >
                {tutorVacation ? 'Изменить отпуск' : 'В отпуск'}
              </button>
              {tutorVacation ? (
                <button
                  type="button"
                  className="btn btn--ghost btn--sm"
                  disabled={vacationCanceling}
                  onClick={() => setVacationCancelOpen(true)}
                >
                  Отменить отпуск
                </button>
              ) : null}
            </div>
          </section>

          <section className="settings-card settings-card--muted">
            <SettingsCardHeader
              icon={SETTINGS_CARD_ICONS.development}
              title="В разработке"
              muted
            />
            <p className="settings-card__desc">
              LeO активно развивается — здесь появятся новые настройки и возможности.
              Следите за обновлениями.
            </p>
            <p className="settings-card__badge">Скоро</p>
          </section>
        </div>
        <AppVersionFooter />
      </div>
    </div>
    {vacationOpen ? (
      <VacationDrawer
        variant="tutor"
        existing={tutorVacation}
        onClose={() => setVacationOpen(false)}
      />
    ) : null}
    <ConfirmDialog
      open={vacationCancelOpen}
      title="Отменить отпуск?"
      description="Уроки учеников и личные списки снова появятся в расписании."
      confirmLabel="Отменить отпуск"
      cancelLabel="Назад"
      loading={vacationCanceling}
      onConfirm={() => {
        void (async () => {
          if (!tutorVacation) {
            setVacationCancelOpen(false);
            return;
          }
          setVacationCanceling(true);
          setError(null);
          try {
            await returnFromVacation(tutorVacation.id);
            setVacationCancelOpen(false);
          } catch (e) {
            setError(e instanceof Error ? e.message : 'Не удалось отменить отпуск');
          } finally {
            setVacationCanceling(false);
          }
        })();
      }}
      onCancel={() => {
        if (!vacationCanceling) setVacationCancelOpen(false);
      }}
    />
    </>
  );
}
