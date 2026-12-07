package bot

import (
	"strings"
	"testing"
	"time"

	"github.com/fedortarasov/leo-bot/internal/tutorapi"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

func TestFormatTutor_notifyEnabled(t *testing.T) {
	b := &Bot{}
	text := b.formatTutor(tutorapi.Tutor{
		Name:     "Anna",
		Timezone: "Europe/Minsk",
		TelegramNotify: tutorapi.TelegramNotify{
			Enabled:     true,
			LeadMinutes: 30,
			Silent:      false,
		},
	})
	assert.Contains(t, text, "Anna")
	assert.Contains(t, text, "Уведомления: вкл, за 30 мин, со звуком")
}

func TestFormatTutor_notifyDisabled(t *testing.T) {
	b := &Bot{}
	text := b.formatTutor(tutorapi.Tutor{
		Name:     "Anna",
		Timezone: "Europe/Minsk",
		TelegramNotify: tutorapi.TelegramNotify{
			Enabled: false,
		},
	})
	assert.Contains(t, text, "Уведомления: выкл")
}

func TestFormatSchedule_empty(t *testing.T) {
	b := &Bot{}
	assert.Equal(t, "# На сегодня\n\nНет записей", b.formatSchedule("На сегодня", tutorapi.Schedule{}, time.Time{}, false))
}

func TestFormatSchedule_interleavesPersonalEvents(t *testing.T) {
	b := &Bot{}
	text := b.formatSchedule("На сегодня", tutorapi.Schedule{
		Timezone: "UTC",
		Lessons: []tutorapi.Lesson{{
			StartUTC:    "2026-07-20T12:00:00Z",
			StudentName: "Leo",
			Status:      "planned",
			DurationMin: 60,
		}},
		Events: []tutorapi.PersonalEvent{{
			StartUTC:    "2026-07-20T10:00:00Z",
			Title:       "Yoga",
			GroupName:   "Здоровье",
			DurationMin: 45,
		}},
	}, time.Time{}, false)
	assert.Contains(t, text, "| День | События |")
	assert.Contains(t, text, "Yoga")
	assert.Contains(t, text, "Здоровье")
	assert.Contains(t, text, "Leo")
	assert.NotContains(t, text, "запланирован")
	assert.NotContains(t, text, "оплачен")
	assert.NotContains(t, text, "мин")
	yogaIdx := strings.Index(text, "Yoga")
	leoIdx := strings.Index(text, "Leo")
	assert.Greater(t, leoIdx, yogaIdx)
	assert.Contains(t, text, "Yoga** (Здоровье)<br>")
	assert.NotContains(t, text, ", ")
}

func TestFormatSchedule_groupsEventsByDay(t *testing.T) {
	b := &Bot{}
	text := b.formatSchedule("На неделю", tutorapi.Schedule{
		Timezone: "UTC",
		Lessons: []tutorapi.Lesson{
			{StartUTC: "2026-07-20T10:00:00Z", StudentName: "Leo"},
			{StartUTC: "2026-07-21T11:00:00Z", StudentName: "Anna"},
		},
	}, time.Time{}, false)
	assert.Contains(t, text, "| День | События |")
	assert.Contains(t, text, "Mon 20.07")
	assert.Contains(t, text, "Tue 21.07")
	assert.Greater(t, strings.Index(text, "Tue 21.07"), strings.Index(text, "Mon 20.07"))
}

func TestFormatSchedule_splitsTodayAroundNow(t *testing.T) {
	b := &Bot{}
	now := time.Date(2026, 7, 20, 11, 0, 0, 0, time.UTC)
	text := b.formatSchedule("На сегодня", tutorapi.Schedule{
		Timezone: "UTC",
		Lessons: []tutorapi.Lesson{{
			StartUTC:    "2026-07-20T12:00:00Z",
			StudentName: "Leo",
		}},
		Events: []tutorapi.PersonalEvent{{
			StartUTC:  "2026-07-20T09:00:00Z",
			Title:     "Yoga",
			GroupName: "Здоровье",
		}},
	}, now, true)
	assert.Contains(t, text, nowSplitLabel)
	assert.Greater(t, strings.Index(text, nowSplitLabel), strings.Index(text, "Yoga"))
	assert.Greater(t, strings.Index(text, "Leo"), strings.Index(text, nowSplitLabel))
	assert.Contains(t, text, "Yoga** (Здоровье)<br>"+nowSplitLabel+"<br>")
	assert.NotContains(t, text, ", ")

	allFuture := b.formatSchedule("На сегодня", tutorapi.Schedule{
		Timezone: "UTC",
		Lessons: []tutorapi.Lesson{{
			StartUTC:    "2026-07-20T12:00:00Z",
			StudentName: "Leo",
		}},
	}, time.Date(2026, 7, 20, 8, 0, 0, 0, time.UTC), true)
	assert.NotContains(t, allFuture, nowSplitLabel)
}

func TestFormatLessonReminder_includesMeetURL(t *testing.T) {
	b := &Bot{}
	meet := "https://meet.google.com/abc-defg-hij"
	lesson := tutorapi.Lesson{
		StartUTC:    "2026-07-20T14:00:00Z",
		StudentName: "Leo",
		MeetURL:     &meet,
	}
	tutorText := b.formatLessonReminder(lesson, "Europe/Moscow", 30*time.Minute, false)
	assert.Contains(t, tutorText, "**Leo**")
	assert.Contains(t, tutorText, "17:00")
	assert.Contains(t, tutorText, "tg://time?unix=")
	assert.NotContains(t, tutorText, meet)

	studentText := b.formatLessonReminder(lesson, "Europe/Moscow", 30*time.Minute, true)
	assert.Contains(t, studentText, "Урок через 30 мин")
	assert.Contains(t, studentText, "17:00")
	assert.NotContains(t, studentText, "**Leo**")
	assert.NotContains(t, studentText, meet)

	kb := meetJoinKeyboard(meet)
	require.NotNil(t, kb)
	require.Len(t, kb.InlineKeyboard, 1)
	require.Len(t, kb.InlineKeyboard[0], 1)
	assert.Equal(t, "Подключиться", kb.InlineKeyboard[0][0].Text)
	assert.Equal(t, meet, kb.InlineKeyboard[0][0].URL)
	assert.Equal(t, "primary", kb.InlineKeyboard[0][0].Style)
}

func TestFormatLessonReminder_unpaidWhenBalanceShort(t *testing.T) {
	b := &Bot{}
	covered := b.formatLessonReminder(tutorapi.Lesson{
		StartUTC:    "2026-07-20T14:00:00Z",
		StudentName: "Leo",
	}, "UTC", 30*time.Minute, false)
	assert.NotContains(t, covered, "не оплачен")

	short := b.formatLessonReminder(tutorapi.Lesson{
		StartUTC:    "2026-07-20T14:00:00Z",
		StudentName: "Leo",
		Unpaid:      true,
	}, "UTC", 30*time.Minute, true)
	assert.Contains(t, short, "не оплачен")
}

func TestFormatLessonReminder_omitsEmptyMeetURL(t *testing.T) {
	b := &Bot{}
	text := b.formatLessonReminder(tutorapi.Lesson{
		StartUTC:    "2026-07-20T14:00:00Z",
		StudentName: "Leo",
	}, "UTC", 15*time.Minute, false)
	assert.Contains(t, text, "# Урок через 15 мин")
	assert.Contains(t, text, "**Leo**")
	assert.Contains(t, text, "14:00")
	assert.Nil(t, meetJoinKeyboard(""))
}

func TestFormatLessonReschedule_tutorAndStudent(t *testing.T) {
	b := &Bot{}
	move := tutorapi.LessonReschedule{
		FromStartUTC: "2026-09-12T11:00:00.000Z",
		ToStartUTC:   "2026-09-15T13:30:00.000Z",
		StudentName:  "Leo",
		Charged:      false,
	}
	tutorText := b.formatLessonReschedule(move, "Europe/Moscow", false)
	assert.Contains(t, tutorText, "Урок перенесён")
	assert.Contains(t, tutorText, "**Leo**")
	assert.Contains(t, tutorText, "без списания")
	assert.Contains(t, tutorText, "tg://time?unix=")
	assert.NotContains(t, tutorText, "последующие")

	charged := move
	charged.Charged = true
	studentText := b.formatLessonReschedule(charged, "Europe/Moscow", true)
	assert.Contains(t, studentText, "Урок перенесён")
	assert.Contains(t, studentText, "со списанием")
	assert.NotContains(t, studentText, "**Leo**")
}

func TestFormatLessonCreated_tutorAndStudent(t *testing.T) {
	b := &Bot{}
	notice := tutorapi.LessonCreated{
		StartUTC:    "2026-09-15T13:30:00.000Z",
		StudentName: "Leo",
	}
	tutorText := b.formatLessonCreated(notice, "Europe/Moscow", false)
	assert.Contains(t, tutorText, "Новый урок")
	assert.Contains(t, tutorText, "**Leo**")
	assert.Contains(t, tutorText, "tg://time?unix=")
	assert.NotContains(t, tutorText, "перенесён")
	assert.NotContains(t, tutorText, "списан")

	studentText := b.formatLessonCreated(notice, "Europe/Moscow", true)
	assert.Contains(t, studentText, "Новый урок")
	assert.NotContains(t, studentText, "**Leo**")
}

func TestFormatLessonCreated_series(t *testing.T) {
	b := &Bot{}
	text := b.formatLessonCreated(tutorapi.LessonCreated{
		StartUTC:    "2030-06-03T06:00:00.000Z",
		StudentName: "Leo",
		Series: []tutorapi.LessonRescheduleSlot{{
			Weekdays:     []int{0, 3},
			StartMinutes: 360,
		}},
	}, "UTC", false)
	assert.Contains(t, text, "Уроки будут проходить по Пн и Чт в 06:00")
	assert.NotContains(t, text, "последующие")
}

func TestFormatLessonDeleted_tutorAndStudent(t *testing.T) {
	b := &Bot{}
	notice := tutorapi.LessonDeleted{
		StartUTC:    "2026-09-15T13:30:00.000Z",
		StudentName: "Leo",
	}
	tutorText := b.formatLessonDeleted(notice, "Europe/Moscow", false)
	assert.Contains(t, tutorText, "Урок отменён")
	assert.Contains(t, tutorText, "**Leo**")
	assert.Contains(t, tutorText, "tg://time?unix=")
	assert.Contains(t, tutorText, "~~")
	assert.NotContains(t, tutorText, "последующие")
	assert.NotContains(t, tutorText, "списан")

	studentText := b.formatLessonDeleted(notice, "Europe/Moscow", true)
	assert.Contains(t, studentText, "Урок отменён")
	assert.NotContains(t, studentText, "**Leo**")
}

func TestFormatLessonDeleted_charged(t *testing.T) {
	b := &Bot{}
	text := b.formatLessonDeleted(tutorapi.LessonDeleted{
		StartUTC:    "2026-09-15T13:30:00.000Z",
		StudentName: "Leo",
		Charged:     true,
	}, "UTC", true)
	assert.Contains(t, text, "со списанием")
	assert.NotContains(t, text, "без списания")
}

func TestFormatLessonDeleted_series(t *testing.T) {
	b := &Bot{}
	text := b.formatLessonDeleted(tutorapi.LessonDeleted{
		StartUTC:        "2030-06-03T06:00:00.000Z",
		StudentName:     "Leo",
		CancelFollowing: true,
	}, "UTC", false)
	assert.Contains(t, text, "Урок отменён")
	assert.Contains(t, text, "Все последующие уроки отменены")
}

func TestFormatDstChange_tutorOtherZone(t *testing.T) {
	b := &Bot{}
	now := time.Date(2026, 3, 22, 12, 0, 0, 0, time.UTC)
	text := b.formatDstChange(tutorapi.DstChange{
		TransitionAt:   "2026-03-29T01:00:00.000Z",
		Zone:           "Europe/Berlin",
		FromOffsetMin:  60,
		ToOffsetMin:    120,
		OtherPartyName: "Berlin Student",
		ZoneOwner:      "other",
	}, "tutor", now)
	assert.Contains(t, text, "Смена часового пояса")
	assert.Contains(t, text, "Через 7 дней")
	assert.Contains(t, text, "(29.03)")
	assert.Contains(t, text, "в поясе ученика **Berlin Student**")
	assert.Contains(t, text, "переход на летнее время")
	assert.Contains(t, text, "+1 ч")
	assert.Contains(t, text, "проверьте расписание")
	assert.NotContains(t, text, "UTC")
	assert.NotContains(t, text, "летнее/зимнее")
}

func TestFormatDstChange_studentSelfZone(t *testing.T) {
	b := &Bot{}
	now := time.Date(2026, 3, 22, 12, 0, 0, 0, time.UTC)
	text := b.formatDstChange(tutorapi.DstChange{
		TransitionAt:   "2026-03-29T01:00:00.000Z",
		Zone:           "Europe/Berlin",
		FromOffsetMin:  60,
		ToOffsetMin:    120,
		OtherPartyName: "Moscow Tutor",
		ZoneOwner:      "self",
	}, "student", now)
	assert.Contains(t, text, "в вашем поясе")
	assert.Contains(t, text, "переход на летнее время")
	assert.Contains(t, text, "+1 ч")
	assert.NotContains(t, text, "Moscow Tutor")
}

func TestFormatDstChange_dateUsesNoticeZone(t *testing.T) {
	b := &Bot{}
	// Sydney spring-forward is 2026-10-04 03:00 AEDT = 2026-10-03T16:00:00Z.
	// That same instant is still 03.10 in Europe/Moscow, so a viewer-TZ label is the wrong day.
	now := time.Date(2026, 9, 27, 12, 0, 0, 0, time.UTC)
	text := b.formatDstChange(tutorapi.DstChange{
		TransitionAt:   "2026-10-03T16:00:00.000Z",
		Zone:           "Australia/Sydney",
		FromOffsetMin:  600,
		ToOffsetMin:    660,
		OtherPartyName: "Sydney Student",
		ZoneOwner:      "other",
	}, "tutor", now)
	assert.Contains(t, text, "(04.10)")
	assert.NotContains(t, text, "(03.10)")
	assert.Contains(t, text, "в поясе ученика **Sydney Student**")
}

func TestFormatDstChange_sameLocalDayIsToday(t *testing.T) {
	b := &Bot{}
	// Transition at 03:00 Berlin on 29.03; send notice earlier the same local morning.
	// Hour-ceil would still say "Завтра"; calendar day in notice.Zone must say "Сегодня".
	now := time.Date(2026, 3, 29, 0, 30, 0, 0, time.UTC) // 01:30 Berlin
	text := b.formatDstChange(tutorapi.DstChange{
		TransitionAt:  "2026-03-29T01:00:00.000Z", // 02:00 CET → 03:00 CEST
		Zone:          "Europe/Berlin",
		FromOffsetMin: 60,
		ToOffsetMin:   120,
		ZoneOwner:     "self",
	}, "tutor", now)
	assert.Contains(t, text, "Сегодня")
	assert.Contains(t, text, "(29.03)")
	assert.NotContains(t, text, "Завтра")
}

func TestFormatDstChange_autumnBack(t *testing.T) {
	b := &Bot{}
	now := time.Date(2026, 10, 18, 12, 0, 0, 0, time.UTC)
	text := b.formatDstChange(tutorapi.DstChange{
		TransitionAt:  "2026-10-25T01:00:00.000Z",
		Zone:          "Europe/Berlin",
		FromOffsetMin: 120,
		ToOffsetMin:   60,
		ZoneOwner:     "self",
	}, "tutor", now)
	assert.Contains(t, text, "(25.10)")
	assert.Contains(t, text, "переход на зимнее время")
	assert.Contains(t, text, minusSign+"1 ч")
}

func TestFormatVacation_studentOwn(t *testing.T) {
	b := &Bot{}
	next := "2026-10-21T12:00:00Z"
	text := b.formatVacation(tutorapi.Vacation{
		Scope:         "student",
		StudentName:   "Leo",
		StartDate:     "2026-10-07",
		EndDate:       "2026-10-20",
		RemovedStarts: []string{"2026-10-09T12:00:00Z", "2026-10-07T12:00:00Z"},
		NextStartUTC:  &next,
	}, "Europe/Moscow", "student")
	assert.Contains(t, text, "# Хорошего отдыха")
	assert.Contains(t, text, "Уроки сняты:")
	assert.Contains(t, text, "~~")
	assert.Contains(t, text, "07.10 15:00")
	assert.Contains(t, text, "09.10 15:00")
	assert.Greater(t, strings.Index(text, "09.10 15:00"), strings.Index(text, "07.10 15:00"))
	assert.Contains(t, text, "Следующий урок по расписанию:")
	assert.Contains(t, text, "21.10 15:00")
	assert.Contains(t, text, "tg://time?unix=")
	assert.NotContains(t, text, "Отпуск ученика")
	assert.NotContains(t, text, "Снеговичок")
	assert.NotContains(t, text, "**Leo**")
}

func TestFormatVacation_tutorSeesStudent(t *testing.T) {
	b := &Bot{}
	next := "2026-10-21T12:00:00Z"
	text := b.formatVacation(tutorapi.Vacation{
		Scope:         "student",
		StudentName:   "Leo",
		StartDate:     "2026-10-07",
		EndDate:       "2026-10-20",
		RemovedStarts: []string{"2026-10-07T12:00:00Z"},
		NextStartUTC:  &next,
	}, "Europe/Moscow", "tutor")
	assert.Contains(t, text, "# Отпуск ученика")
	assert.Contains(t, text, "**Leo** отдыхает с 07.10 по 20.10.")
	assert.Contains(t, text, "Уроки сняты:")
	assert.Contains(t, text, "~~")
	assert.Contains(t, text, "07.10 15:00")
	assert.Contains(t, text, "Следующий урок:")
	assert.NotContains(t, text, "по расписанию")
	assert.NotContains(t, text, "пройдёт")
	assert.NotContains(t, text, "Хорошего отдыха")
	assert.NotContains(t, text, "Снеговичок")
}

func TestFormatVacation_teacherVacationToStudent(t *testing.T) {
	b := &Bot{}
	next := "2026-10-21T12:00:00Z"
	text := b.formatVacation(tutorapi.Vacation{
		Scope:         "tutor",
		StartDate:     "2026-10-07",
		EndDate:       "2026-10-20",
		RemovedStarts: []string{"2026-10-07T12:00:00Z"},
		NextStartUTC:  &next,
	}, "Europe/Moscow", "student")
	assert.Contains(t, text, "# ⛄ Снеговичок устал и будет отдыхать")
	assert.Contains(t, text, "Преподаватель в отпуске с 07.10 по 20.10.")
	assert.Contains(t, text, "Уроки сняты:")
	assert.Contains(t, text, "~~")
	assert.Contains(t, text, "07.10 15:00")
	assert.Contains(t, text, "Следующий урок после отпуска:")
	assert.Contains(t, text, "21.10 15:00")
	assert.NotContains(t, text, "Хорошего отдыха")
	assert.NotContains(t, text, "Отпуск ученика")
	assert.NotContains(t, text, "по расписанию")
	assert.NotContains(t, text, "пройдёт")
	assert.NotContains(t, text, "До отпуска")
}

func TestFormatVacation_unchangedBeforeTutorVacation(t *testing.T) {
	b := &Bot{}
	next := "2026-12-29T16:00:00Z"
	text := b.formatVacation(tutorapi.Vacation{
		Scope:           "tutor",
		StartDate:       "2026-12-25",
		EndDate:         "2026-12-31",
		RemovedStarts:   []string{"2026-12-26T16:00:00Z"},
		UnchangedStarts: []string{"2026-12-15T16:00:00Z", "2026-12-08T16:00:00Z"},
		NextStartUTC:    &next,
	}, "Europe/Moscow", "student")
	assert.Contains(t, text, "Преподаватель в отпуске с 25.12 по 31.12.")
	assert.Contains(t, text, "До отпуска занятия пройдут как обычно:")
	assert.Greater(t, strings.Index(text, "15.12 19:00"), strings.Index(text, "08.12 19:00"))
	removed := strings.Index(text, "~~")
	unchanged := strings.Index(text, "08.12 19:00")
	assert.Greater(t, unchanged, removed)
	plain := text[strings.Index(text, "До отпуска"):]
	assert.NotContains(t, plain, "~~")
	assert.Contains(t, text, "Следующий урок после отпуска:")
	assert.Contains(t, text, "29.12 19:00")
}

func TestFormatVacation_tutorSummary(t *testing.T) {
	b := &Bot{}
	text := b.formatVacation(tutorapi.Vacation{
		Scope:     "tutor",
		StartDate: "2026-12-25",
		EndDate:   "2026-12-31",
		RemovedLessons: []tutorapi.VacationRemovedLesson{
			{StudentName: "Boris", StartUTC: "2026-12-26T16:00:00Z"},
			{StudentName: "Anna", StartUTC: "2026-12-25T16:00:00Z"},
		},
		RemovedEvents: []tutorapi.VacationRemovedEvent{
			{Title: "Work call", StartUTC: "2026-12-25T08:00:00Z"},
		},
	}, "Europe/Moscow", "tutor")
	assert.Contains(t, text, "# ⛄ Снеговичок устал и будет отдыхать")
	assert.Contains(t, text, "Отпуск с 25.12 по 31.12.")
	assert.Contains(t, text, "Снятые уроки:")
	assert.Contains(t, text, "**Anna** ~~")
	assert.Contains(t, text, "**Boris** ~~")
	assert.Greater(t, strings.Index(text, "**Boris**"), strings.Index(text, "**Anna**"))
	assert.Contains(t, text, "Снятые события:")
	assert.Contains(t, text, "~~")
	assert.Contains(t, text, "Work call")
	assert.NotContains(t, text, "Уроки сняты")
	assert.NotContains(t, text, "Следующий урок")

	empty := b.formatVacation(tutorapi.Vacation{
		Scope:     "tutor",
		StartDate: "2026-12-25",
		EndDate:   "2026-12-31",
	}, "Europe/Moscow", "tutor")
	assert.Contains(t, empty, "Ничего не снято: в эти даты не было уроков и выбранных событий.")
	assert.NotContains(t, empty, "Уроки сняты")
}

func TestFormatVacation_afterVacationUnassigned(t *testing.T) {
	b := &Bot{}
	text := b.formatVacation(tutorapi.Vacation{
		Scope:         "tutor",
		StartDate:     "2026-12-25",
		EndDate:       "2026-12-31",
		RemovedStarts: []string{"2026-12-26T16:00:00Z"},
	}, "Europe/Moscow", "student")
	assert.Contains(t, text, "После отпуска урок пока не назначен")
	assert.NotContains(t, text, "Следующий урок пока не назначен")
}

func TestFormatVacation_emptyRemovedStarts(t *testing.T) {
	b := &Bot{}
	next := "2026-10-21T12:00:00Z"
	text := b.formatVacation(tutorapi.Vacation{
		Scope:         "student",
		StartDate:     "2026-10-07",
		EndDate:       "2026-10-20",
		RemovedStarts: []string{},
		NextStartUTC:  &next,
	}, "Europe/Moscow", "student")
	assert.Contains(t, text, "Уроки сняты: нет запланированных занятий в этом периоде")
	assert.NotContains(t, text, "~~")
	assert.Contains(t, text, "Следующий урок по расписанию:")
}

func TestFormatVacation_noNextLesson(t *testing.T) {
	b := &Bot{}
	text := b.formatVacation(tutorapi.Vacation{
		Scope:         "student",
		StartDate:     "2026-10-07",
		EndDate:       "2026-10-20",
		RemovedStarts: []string{"2026-10-07T12:00:00Z"},
	}, "Europe/Moscow", "student")
	assert.Contains(t, text, "Следующий урок пока не назначен")
	assert.NotContains(t, text, "по расписанию")
	assert.Contains(t, text, "~~")
}

func TestFormatVacationCancelled_studentAndTutor(t *testing.T) {
	b := &Bot{}
	studentText := b.formatVacationCancelled(tutorapi.VacationCancelled{
		Scope:            "student",
		StudentName:      "Leo",
		RestoredFromDate: "2026-10-05",
	}, "student")
	assert.Contains(t, studentText, "# Отпуск отменён")
	assert.Contains(t, studentText, "Занятия с 05.10 снова в расписании.")
	assert.NotContains(t, studentText, "**Leo**")

	tutorText := b.formatVacationCancelled(tutorapi.VacationCancelled{
		Scope:            "student",
		StudentName:      "Leo",
		RestoredFromDate: "2026-10-05",
	}, "tutor")
	assert.Contains(t, tutorText, "# Отпуск отменён")
	assert.Contains(t, tutorText, "Занятия **Leo** с 05.10 снова в расписании.")
}

func TestFormatLessonReschedule_seriesSameTimeAndSplitTimes(t *testing.T) {
	b := &Bot{}
	sameTime := tutorapi.LessonReschedule{
		FromStartUTC: "2026-09-12T15:00:00.000Z",
		ToStartUTC:   "2026-09-12T15:00:00.000Z",
		StudentName:  "Leo",
		Series: []tutorapi.LessonRescheduleSlot{{
			Weekdays:     []int{0, 3},
			StartMinutes: 1080,
		}},
	}
	sameText := b.formatLessonReschedule(sameTime, "UTC", false)
	assert.Contains(t, sameText, "Все последующие уроки будут проходить по Пн и Чт в 18:00")

	split := sameTime
	split.Series = []tutorapi.LessonRescheduleSlot{
		{Weekdays: []int{0}, StartMinutes: 1140},
		{Weekdays: []int{3}, StartMinutes: 1080},
	}
	splitText := b.formatLessonReschedule(split, "UTC", true)
	assert.Contains(t, splitText, "Все последующие уроки будут проходить по Пн в 19:00 и Чт в 18:00")
	assert.NotContains(t, splitText, "**Leo**")
}

func TestFormatLessonCell_usesTimezone(t *testing.T) {
	b := &Bot{}
	line := b.formatLessonCell(tutorapi.Lesson{
		StartUTC:    "2026-07-20T14:00:00Z",
		StudentName: "Ivan",
		Status:      "planned",
		DurationMin: 60,
		Paid:        true,
	}, "Europe/Moscow")
	assert.Contains(t, line, "17:00")
	assert.NotContains(t, line, "14:00")
	assert.NotContains(t, line, "оплачен")
	assert.NotContains(t, line, "мин")
	assert.NotContains(t, line, "запланирован")
	assert.NotContains(t, line, "Mon")
}

func TestFormatLessonCell_cancelledStaysInTable(t *testing.T) {
	b := &Bot{}
	line := b.formatLessonCell(tutorapi.Lesson{
		StartUTC:    "2026-07-20T14:00:00Z",
		StudentName: "Ivan",
		Status:      "cancelled",
	}, "UTC")
	assert.True(t, strings.HasPrefix(line, "~~"))
	assert.Contains(t, line, "Ivan")

	text := b.formatSchedule("На сегодня", tutorapi.Schedule{
		Timezone: "UTC",
		Lessons: []tutorapi.Lesson{
			{StartUTC: "2026-07-20T10:00:00Z", StudentName: "Anna", Status: "planned"},
			{StartUTC: "2026-07-20T11:00:00Z", StudentName: "Ivan", Status: "cancelled"},
			{StartUTC: "2026-07-20T12:00:00Z", StudentName: "Leo", Status: "planned"},
		},
	}, time.Time{}, false)
	assert.Contains(t, text, "| День | События |")
	assert.Contains(t, text, "~~")
	anna := strings.Index(text, "Anna")
	ivan := strings.Index(text, "Ivan")
	leo := strings.Index(text, "Leo")
	require.Greater(t, ivan, anna)
	require.Greater(t, leo, ivan)
	assert.Contains(t, text, "Anna**<br>")
	assert.Contains(t, text, "**Ivan**~~<br>")
	assert.NotContains(t, text, ", ")
}

func TestMdDateTime_usesUnixAndTutorLabel(t *testing.T) {
	got := mdDateTime("2026-07-20T14:00:00Z", "Europe/Moscow", "15:04", "t")
	assert.Contains(t, got, "17:00")
	assert.Contains(t, got, "tg://time?unix=1784556000")
	assert.Contains(t, got, "format=t")
}

func TestUnixUTC_acceptsFractionalSeconds(t *testing.T) {
	u, ok := unixUTC("2026-09-12T11:00:00.000Z")
	require.True(t, ok)
	assert.Equal(t, int64(1789210800), u)

	u, ok = unixUTC("2026-09-12T11:00:00Z")
	require.True(t, ok)
	assert.Equal(t, int64(1789210800), u)
}

func TestMdEscape_protectsNames(t *testing.T) {
	assert.Equal(t, `Ann\*a`, mdEscape("Ann*a"))
}

func TestSlotsWeekTitle(t *testing.T) {
	assert.Equal(t, "Свободные слоты — эта неделя", slotsWeekTitle(0))
	assert.Equal(t, "Свободные слоты — следующая неделя", slotsWeekTitle(1))
	assert.Equal(t, "Свободные слоты — через 2 нед.", slotsWeekTitle(2))
}

func TestFormatStudents_signedBalance(t *testing.T) {
	b := &Bot{}
	text := b.formatStudents("Ученики", []tutorapi.Student{
		{ID: "a", Name: "Anna", Currency: "EUR", BalanceKind: "money", Prepaid: 10, Debt: 2.5},
		{ID: "b", Name: "Boris", Currency: "EUR", BalanceKind: "money", Prepaid: 0, Debt: 4},
		{ID: "c", Name: "Cira", Currency: "EUR", BalanceKind: "money", Prepaid: 0, Debt: 0},
	})
	assert.Contains(t, text, "| Ученик | Баланс |")
	assert.NotContains(t, text, "Предоплата")
	assert.NotContains(t, text, "Долг")
	assert.Contains(t, text, "| Anna | +7.50 EUR |")
	assert.Contains(t, text, "| Boris | **−4.00 EUR** |")
	assert.Contains(t, text, "| Cira | 0.00 EUR |")
}

func TestFormatStudents_lessonsAndDependent(t *testing.T) {
	b := &Bot{}
	payerID := "payer"
	text := b.formatStudents("Ученики", []tutorapi.Student{
		{ID: payerID, Name: "Anna", Currency: "EUR", BalanceKind: "lessons", Prepaid: 3, Debt: 0},
		{ID: "child", Name: "Leo", Currency: "EUR", BalanceKind: "lessons", BillingStudentID: &payerID},
	})
	assert.Contains(t, text, "| Anna | +3 ур. |")
	assert.Contains(t, text, "| Leo | Anna |")
	assert.NotContains(t, text, "через")
}

func TestFormatDebts_onlyNegativeSortedByLargest(t *testing.T) {
	b := &Bot{}
	rate := 25.0
	payerID := "payer"
	text := b.formatDebts([]tutorapi.Student{
		{ID: "a", Name: "Ada", Currency: "EUR", BalanceKind: "money", Prepaid: 20, Debt: 0},
		{ID: "b", Name: "Boris", Currency: "EUR", BalanceKind: "money", Prepaid: 0, Debt: 4},
		{ID: "c", Name: "Cira", Currency: "EUR", BalanceKind: "money", Prepaid: 1, Debt: 20},
		{ID: "d", Name: "Dina", Currency: "EUR", BalanceKind: "lessons", Prepaid: 0, Debt: 2, Rate: &rate},
		{ID: "e", Name: "Leo", Currency: "EUR", BalanceKind: "money", BillingStudentID: &payerID, Prepaid: 0, Debt: 99},
	})
	assert.Contains(t, text, "# Долги")
	assert.Contains(t, text, "| Ученик | Баланс |")
	assert.NotContains(t, text, "Предоплата")
	assert.NotContains(t, text, "Ada")
	assert.NotContains(t, text, "Leo")
	assert.NotContains(t, text, "+")
	assert.NotContains(t, text, "через")
	dina := strings.Index(text, "Dina")
	cira := strings.Index(text, "Cira")
	boris := strings.Index(text, "Boris")
	require.Greater(t, dina, 0)
	assert.Greater(t, cira, dina)
	assert.Greater(t, boris, cira)
	assert.Contains(t, text, "| Dina | −2 ур. |")
	assert.Contains(t, text, "| Cira | −19.00 EUR |")
	assert.Contains(t, text, "| Boris | −4.00 EUR |")
	assert.Contains(t, text, "| **Итого** | **−73.00 EUR** |")
}

func TestFormatDebts_empty(t *testing.T) {
	b := &Bot{}
	assert.Equal(t, "# Долги\n\nНет должников", b.formatDebts([]tutorapi.Student{
		{Name: "Ada", Currency: "EUR", BalanceKind: "money", Prepaid: 10, Debt: 0},
	}))
}

func TestFormatBalance_signedNet(t *testing.T) {
	b := &Bot{}
	text := b.formatBalance(tutorapi.StudentBalance{
		BalanceKind: "money",
		Currency:    "EUR",
		Prepaid:     10,
		Debt:        2.5,
	})
	assert.Contains(t, text, "**+7.50 EUR**")
	assert.NotContains(t, text, "Предоплата")
	assert.NotContains(t, text, "Долг")

	neg := b.formatBalance(tutorapi.StudentBalance{
		BalanceKind:   "money",
		Currency:      "EUR",
		Prepaid:       0,
		Debt:          4,
		BillingShared: true,
	})
	assert.Contains(t, neg, "**−4.00 EUR**")
	assert.Contains(t, neg, "общий счёт семьи")
}
