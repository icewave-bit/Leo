package bot

import (
	"context"
	"errors"
	"io"
	"log/slog"
	"testing"
	"time"

	"github.com/go-telegram/bot/models"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"

	"github.com/fedortarasov/leo-bot/internal/tutorapi"
)

func plannedLesson(start time.Time) tutorapi.Lesson {
	return tutorapi.Lesson{
		ID:          "lesson-1",
		StartUTC:    start.Format(time.RFC3339),
		Status:      "planned",
		StudentName: "Leo",
		DurationMin: 60,
	}
}

func dueLesson(start time.Time) tutorapi.DueReminder {
	lesson := plannedLesson(start)
	return tutorapi.DueReminder{
		Kind:           "lesson",
		TelegramUserID: 42,
		Role:           "tutor",
		Timezone:       "UTC",
		LeadMinutes:    30,
		Silent:         true,
		Lesson:         &lesson,
	}
}

func TestPollOnce_sendsReminderOnce(t *testing.T) {
	start := time.Now().UTC().Add(25 * time.Minute).Truncate(time.Second)
	meet := "https://meet.google.com/abc-defg-hij"
	reminder := dueLesson(start)
	reminder.Lesson.MeetURL = &meet
	msg := &mockMessenger{}
	mon := &mockMonitor{due: []tutorapi.DueReminder{reminder}}
	b, err := New(Config{
		TelegramClient: msg,
		Monitor:        mon,
		Logger:         slog.New(slog.NewTextHandler(io.Discard, nil)),
		PollInterval:   time.Minute,
	})
	require.NoError(t, err)

	require.NoError(t, b.pollOnce(context.Background()))
	require.Len(t, msg.messages(), 1)

	out := msg.messages()[0]
	assert.Equal(t, int64(42), out.ChatID)
	assert.True(t, out.DisableNotification)
	assert.Contains(t, out.RichMessage.Markdown, "Leo")
	assert.NotContains(t, out.RichMessage.Markdown, meet)
	kb, ok := out.ReplyMarkup.(*models.InlineKeyboardMarkup)
	require.True(t, ok)
	require.Len(t, kb.InlineKeyboard, 1)
	require.Len(t, kb.InlineKeyboard[0], 1)
	assert.Equal(t, "Подключиться", kb.InlineKeyboard[0][0].Text)
	assert.Equal(t, meet, kb.InlineKeyboard[0][0].URL)
	assert.Equal(t, "primary", kb.InlineKeyboard[0][0].Style)
	require.Len(t, mon.markedSent, 1)
	assert.Equal(t, "lesson-1", mon.markedSent[0].EntityID)
	assert.Equal(t, int64(42), mon.markedSent[0].TelegramUserID)

	require.NoError(t, b.pollOnce(context.Background()))
	assert.Len(t, msg.messages(), 1)
	assert.Len(t, mon.markedSent, 1)
	assert.False(t, mon.todayCalled)
}

func TestPollOnce_rescheduledLessonSendsAgain(t *testing.T) {
	start := time.Now().UTC().Add(25 * time.Minute).Truncate(time.Second)
	later := start.Add(time.Hour)
	reminder := dueLesson(start)
	msg := &mockMessenger{}
	mon := &mockMonitor{due: []tutorapi.DueReminder{reminder}}
	b, err := New(Config{
		TelegramClient: msg,
		Monitor:        mon,
		Logger:         slog.New(slog.NewTextHandler(io.Discard, nil)),
		PollInterval:   time.Minute,
	})
	require.NoError(t, err)

	require.NoError(t, b.pollOnce(context.Background()))
	require.Len(t, msg.messages(), 1)
	require.Len(t, mon.markedSent, 1)
	assert.Equal(t, "lesson-1", mon.markedSent[0].EntityID)

	require.NoError(t, b.pollOnce(context.Background()))
	assert.Len(t, msg.messages(), 1)
	assert.Len(t, mon.markedSent, 1)

	mon.due = []tutorapi.DueReminder{dueLesson(later)}
	require.NoError(t, b.pollOnce(context.Background()))
	require.Len(t, msg.messages(), 2)
	require.Len(t, mon.markedSent, 2)
	assert.Equal(t, "lesson-1", mon.markedSent[1].EntityID)
	assert.Equal(t, int64(42), mon.markedSent[1].TelegramUserID)
}

func TestPollOnce_sendsRescheduleNotice(t *testing.T) {
	meet := "https://meet.google.com/abc-defg-hij"
	msg := &mockMessenger{}
	mon := &mockMonitor{
		due: []tutorapi.DueReminder{{
			Kind:           "reschedule",
			TelegramUserID: 42,
			Role:           "tutor",
			Timezone:       "Europe/Moscow",
			Silent:         false,
			Reschedule: &tutorapi.LessonReschedule{
				ID:           "11111111-1111-4111-8111-111111111111",
				LessonID:     "lesson-1",
				FromStartUTC: "2026-09-12T11:00:00Z",
				ToStartUTC:   "2026-09-15T13:30:00Z",
				StudentName:  "Leo",
				Charged:      false,
				MeetURL:      &meet,
			},
		}},
	}
	b, err := New(Config{
		TelegramClient: msg,
		Monitor:        mon,
		Logger:         slog.New(slog.NewTextHandler(io.Discard, nil)),
		PollInterval:   time.Minute,
	})
	require.NoError(t, err)

	require.NoError(t, b.pollOnce(context.Background()))
	require.Len(t, msg.messages(), 1)
	out := msg.messages()[0]
	assert.Equal(t, int64(42), out.ChatID)
	assert.Contains(t, out.RichMessage.Markdown, "**Leo**")
	assert.Contains(t, out.RichMessage.Markdown, "перенесён")
	assert.Contains(t, out.RichMessage.Markdown, "без списания")
	assert.NotContains(t, out.RichMessage.Markdown, meet)
	assert.Nil(t, out.ReplyMarkup)
	require.Len(t, mon.markedSent, 1)
	assert.Equal(t, "reschedule", mon.markedSent[0].Kind)
	assert.Equal(t, "11111111-1111-4111-8111-111111111111", mon.markedSent[0].EntityID)

	require.NoError(t, b.pollOnce(context.Background()))
	assert.Len(t, msg.messages(), 1)
}

func TestPollOnce_rescheduleNearIncludesJoinButton(t *testing.T) {
	meet := "https://meet.google.com/abc-defg-hij"
	start := time.Now().UTC().Add(20 * time.Minute).Truncate(time.Second)
	msg := &mockMessenger{}
	b, err := New(Config{
		TelegramClient: msg,
		Monitor: &mockMonitor{
			due: []tutorapi.DueReminder{{
				Kind:           "reschedule",
				TelegramUserID: 42,
				Role:           "student",
				Timezone:       "UTC",
				Reschedule: &tutorapi.LessonReschedule{
					ID:           "11111111-1111-4111-8111-111111111111",
					LessonID:     "lesson-1",
					FromStartUTC: start.Add(-time.Hour).Format(time.RFC3339),
					ToStartUTC:   start.Format(time.RFC3339),
					StudentName:  "Leo",
					MeetURL:      &meet,
				},
			}},
		},
		Logger:       slog.New(slog.NewTextHandler(io.Discard, nil)),
		PollInterval: time.Minute,
	})
	require.NoError(t, err)

	require.NoError(t, b.pollOnce(context.Background()))
	require.Len(t, msg.messages(), 1)
	out := msg.messages()[0]
	assert.NotContains(t, out.RichMessage.Markdown, meet)
	kb, ok := out.ReplyMarkup.(*models.InlineKeyboardMarkup)
	require.True(t, ok)
	assert.Equal(t, "Подключиться", kb.InlineKeyboard[0][0].Text)
	assert.Equal(t, meet, kb.InlineKeyboard[0][0].URL)
}

func TestPollOnce_sendsCreatedNotice(t *testing.T) {
	meet := "https://meet.google.com/abc-defg-hij"
	msg := &mockMessenger{}
	mon := &mockMonitor{
		due: []tutorapi.DueReminder{{
			Kind:           "created",
			TelegramUserID: 42,
			Role:           "tutor",
			Timezone:       "Europe/Moscow",
			Silent:         false,
			Created: &tutorapi.LessonCreated{
				ID:          "11111111-1111-4111-8111-111111111111",
				LessonID:    "lesson-1",
				StartUTC:    "2026-09-15T13:30:00Z",
				StudentName: "Leo",
				MeetURL:     &meet,
			},
		}},
	}
	b, err := New(Config{
		TelegramClient: msg,
		Monitor:        mon,
		Logger:         slog.New(slog.NewTextHandler(io.Discard, nil)),
		PollInterval:   time.Minute,
	})
	require.NoError(t, err)

	require.NoError(t, b.pollOnce(context.Background()))
	require.Len(t, msg.messages(), 1)
	out := msg.messages()[0]
	assert.Equal(t, int64(42), out.ChatID)
	assert.Contains(t, out.RichMessage.Markdown, "**Leo**")
	assert.Contains(t, out.RichMessage.Markdown, "Новый урок")
	assert.NotContains(t, out.RichMessage.Markdown, meet)
	assert.Nil(t, out.ReplyMarkup)
	require.Len(t, mon.markedSent, 1)
	assert.Equal(t, "created", mon.markedSent[0].Kind)
	assert.Equal(t, "11111111-1111-4111-8111-111111111111", mon.markedSent[0].EntityID)

	require.NoError(t, b.pollOnce(context.Background()))
	assert.Len(t, msg.messages(), 1)
}

func TestPollOnce_createdNearIncludesJoinButton(t *testing.T) {
	meet := "https://meet.google.com/abc-defg-hij"
	start := time.Now().UTC().Add(20 * time.Minute).Truncate(time.Second)
	msg := &mockMessenger{}
	b, err := New(Config{
		TelegramClient: msg,
		Monitor: &mockMonitor{
			due: []tutorapi.DueReminder{{
				Kind:           "created",
				TelegramUserID: 42,
				Role:           "student",
				Timezone:       "UTC",
				Created: &tutorapi.LessonCreated{
					ID:          "11111111-1111-4111-8111-111111111111",
					LessonID:    "lesson-1",
					StartUTC:    start.Format(time.RFC3339),
					StudentName: "Leo",
					MeetURL:     &meet,
				},
			}},
		},
		Logger:       slog.New(slog.NewTextHandler(io.Discard, nil)),
		PollInterval: time.Minute,
	})
	require.NoError(t, err)

	require.NoError(t, b.pollOnce(context.Background()))
	require.Len(t, msg.messages(), 1)
	out := msg.messages()[0]
	assert.NotContains(t, out.RichMessage.Markdown, meet)
	kb, ok := out.ReplyMarkup.(*models.InlineKeyboardMarkup)
	require.True(t, ok)
	assert.Equal(t, "Подключиться", kb.InlineKeyboard[0][0].Text)
	assert.Equal(t, meet, kb.InlineKeyboard[0][0].URL)
}

func TestPollOnce_sendsDeletedNotice(t *testing.T) {
	msg := &mockMessenger{}
	mon := &mockMonitor{
		due: []tutorapi.DueReminder{{
			Kind:           "deleted",
			TelegramUserID: 42,
			Role:           "tutor",
			Timezone:       "Europe/Moscow",
			Silent:         false,
			Deleted: &tutorapi.LessonDeleted{
				ID:          "11111111-1111-4111-8111-111111111111",
				LessonID:    "lesson-1",
				StartUTC:    "2026-09-15T13:30:00Z",
				StudentName: "Leo",
			},
		}},
	}
	b, err := New(Config{
		TelegramClient: msg,
		Monitor:        mon,
		Logger:         slog.New(slog.NewTextHandler(io.Discard, nil)),
		PollInterval:   time.Minute,
	})
	require.NoError(t, err)

	require.NoError(t, b.pollOnce(context.Background()))
	require.Len(t, msg.messages(), 1)
	out := msg.messages()[0]
	assert.Equal(t, int64(42), out.ChatID)
	assert.Contains(t, out.RichMessage.Markdown, "**Leo**")
	assert.Contains(t, out.RichMessage.Markdown, "Урок отменён")
	assert.NotContains(t, out.RichMessage.Markdown, "последующие")
	assert.Nil(t, out.ReplyMarkup)
	require.Len(t, mon.markedSent, 1)
	assert.Equal(t, "deleted", mon.markedSent[0].Kind)
	assert.Equal(t, "11111111-1111-4111-8111-111111111111", mon.markedSent[0].EntityID)

	require.NoError(t, b.pollOnce(context.Background()))
	assert.Len(t, msg.messages(), 1)
}

func TestPollOnce_sendsDstNotice(t *testing.T) {
	msg := &mockMessenger{}
	mon := &mockMonitor{
		due: []tutorapi.DueReminder{{
			Kind:           "dst",
			TelegramUserID: 77,
			Role:           "tutor",
			Timezone:       "Europe/Moscow",
			Silent:         false,
			Dst: &tutorapi.DstChange{
				ID:             "33333333-3333-5333-8333-333333333333",
				TransitionAt:   "2026-03-29T01:00:00.000Z",
				Zone:           "Europe/Berlin",
				FromOffsetMin:  60,
				ToOffsetMin:    120,
				OtherPartyName: "Leo",
				ZoneOwner:      "other",
			},
		}},
	}
	b, err := New(Config{
		TelegramClient: msg,
		Monitor:        mon,
		Logger:         slog.New(slog.NewTextHandler(io.Discard, nil)),
		PollInterval:   time.Minute,
	})
	require.NoError(t, err)

	require.NoError(t, b.pollOnce(context.Background()))
	require.Len(t, msg.messages(), 1)
	out := msg.messages()[0]
	assert.Equal(t, int64(77), out.ChatID)
	assert.Contains(t, out.RichMessage.Markdown, "Смена часового пояса")
	assert.Contains(t, out.RichMessage.Markdown, "**Leo**")
	require.Len(t, mon.markedSent, 1)
	assert.Equal(t, "dst", mon.markedSent[0].Kind)
	assert.Equal(t, "33333333-3333-5333-8333-333333333333", mon.markedSent[0].EntityID)
}

func TestPollOnce_sendsVacationNotice(t *testing.T) {
	next := "2026-10-21T12:00:00Z"
	msg := &mockMessenger{}
	mon := &mockMonitor{
		due: []tutorapi.DueReminder{{
			Kind:           "vacation",
			TelegramUserID: 42,
			Role:           "tutor",
			Timezone:       "Europe/Moscow",
			Silent:         false,
			Vacation: &tutorapi.Vacation{
				ID:            "22222222-2222-4222-8222-222222222222",
				VacationID:    "vacation-entity-id",
				Scope:         "student",
				StudentName:   "Leo",
				StartDate:     "2026-10-07",
				EndDate:       "2026-10-20",
				RemovedStarts: []string{"2026-10-07T12:00:00Z"},
				NextStartUTC:  &next,
			},
		}},
	}
	b, err := New(Config{
		TelegramClient: msg,
		Monitor:        mon,
		Logger:         slog.New(slog.NewTextHandler(io.Discard, nil)),
		PollInterval:   time.Minute,
	})
	require.NoError(t, err)

	require.NoError(t, b.pollOnce(context.Background()))
	require.Len(t, msg.messages(), 1)
	out := msg.messages()[0]
	assert.Equal(t, int64(42), out.ChatID)
	assert.Contains(t, out.RichMessage.Markdown, "Отпуск ученика")
	assert.Contains(t, out.RichMessage.Markdown, "**Leo**")
	assert.Nil(t, out.ReplyMarkup)
	require.Len(t, mon.markedSent, 1)
	assert.Equal(t, "vacation", mon.markedSent[0].Kind)
	assert.Equal(t, "22222222-2222-4222-8222-222222222222", mon.markedSent[0].EntityID)
	assert.NotEqual(t, "vacation-entity-id", mon.markedSent[0].EntityID)

	require.NoError(t, b.pollOnce(context.Background()))
	assert.Len(t, msg.messages(), 1)
}

func TestPollOnce_sendsVacationCancelledNotice(t *testing.T) {
	msg := &mockMessenger{}
	mon := &mockMonitor{
		due: []tutorapi.DueReminder{{
			Kind:           "vacation_cancelled",
			TelegramUserID: 99,
			Role:           "student",
			Timezone:       "Europe/Moscow",
			Silent:         true,
			VacationCancelled: &tutorapi.VacationCancelled{
				ID:               "33333333-3333-4333-8333-333333333333",
				VacationID:       "vacation-entity-id",
				Scope:            "tutor",
				RestoredFromDate: "2026-10-05",
			},
		}},
	}
	b, err := New(Config{
		TelegramClient: msg,
		Monitor:        mon,
		Logger:         slog.New(slog.NewTextHandler(io.Discard, nil)),
		PollInterval:   time.Minute,
	})
	require.NoError(t, err)

	require.NoError(t, b.pollOnce(context.Background()))
	require.Len(t, msg.messages(), 1)
	out := msg.messages()[0]
	assert.Equal(t, int64(99), out.ChatID)
	assert.True(t, out.DisableNotification)
	assert.Contains(t, out.RichMessage.Markdown, "Отпуск отменён")
	assert.Contains(t, out.RichMessage.Markdown, "Занятия с 05.10 снова в расписании.")
	assert.Nil(t, out.ReplyMarkup)
	require.Len(t, mon.markedSent, 1)
	assert.Equal(t, "vacation_cancelled", mon.markedSent[0].Kind)
	assert.Equal(t, "33333333-3333-4333-8333-333333333333", mon.markedSent[0].EntityID)
	assert.NotEqual(t, "vacation-entity-id", mon.markedSent[0].EntityID)

	require.NoError(t, b.pollOnce(context.Background()))
	assert.Len(t, msg.messages(), 1)
}

func TestPollOnce_emptyDueDoesNotSend(t *testing.T) {
	msg := &mockMessenger{}
	mon := &mockMonitor{}
	b, err := New(Config{
		TelegramClient: msg,
		Monitor:        mon,
		Logger:         slog.New(slog.NewTextHandler(io.Discard, nil)),
		PollInterval:   time.Minute,
	})
	require.NoError(t, err)

	require.NoError(t, b.pollOnce(context.Background()))
	assert.Empty(t, msg.messages())
	assert.Empty(t, mon.markedSent)
	assert.False(t, mon.todayCalled)
}

func TestPollOnce_sendsPersonalReminder(t *testing.T) {
	start := time.Now().UTC().Add(25 * time.Minute).Truncate(time.Second)
	msg := &mockMessenger{}
	b, err := New(Config{
		TelegramClient: msg,
		Monitor: &mockMonitor{
			due: []tutorapi.DueReminder{{
				Kind:           "personal",
				TelegramUserID: 7,
				Role:           "tutor",
				Timezone:       "UTC",
				LeadMinutes:    30,
				Event: &tutorapi.PersonalEvent{
					ID:          "pe-1",
					Title:       "Yoga",
					StartUTC:    start.Format(time.RFC3339),
					DurationMin: 45,
					GroupName:   "Здоровье",
				},
			}},
		},
		Logger:       slog.New(slog.NewTextHandler(io.Discard, nil)),
		PollInterval: time.Minute,
	})
	require.NoError(t, err)

	require.NoError(t, b.pollOnce(context.Background()))
	require.Len(t, msg.messages(), 1)
	assert.Equal(t, int64(7), msg.messages()[0].ChatID)
	assert.Contains(t, msg.messages()[0].RichMessage.Markdown, "Yoga")
	assert.NotContains(t, msg.messages()[0].RichMessage.Markdown, "урок")
}

func TestPollOnce_usesLeadMinutesFromPayload(t *testing.T) {
	start := time.Now().UTC().Add(12 * time.Minute).Truncate(time.Second)
	reminder := dueLesson(start)
	reminder.LeadMinutes = 15
	reminder.Silent = false
	msg := &mockMessenger{}
	b, err := New(Config{
		TelegramClient: msg,
		Monitor:        &mockMonitor{due: []tutorapi.DueReminder{reminder}},
		Logger:         slog.New(slog.NewTextHandler(io.Discard, nil)),
		PollInterval:   time.Minute,
	})
	require.NoError(t, err)

	require.NoError(t, b.pollOnce(context.Background()))
	require.Len(t, msg.messages(), 1)
	assert.Contains(t, msg.messages()[0].RichMessage.Markdown, "15 мин")
}

func TestPollOnce_studentReminder(t *testing.T) {
	start := time.Now().UTC().Add(25 * time.Minute).Truncate(time.Second)
	meet := "https://meet.google.com/stu-dent-link"
	lesson := plannedLesson(start)
	lesson.MeetURL = &meet
	msg := &mockMessenger{}
	b, err := New(Config{
		TelegramClient: msg,
		Monitor: &mockMonitor{
			due: []tutorapi.DueReminder{{
				Kind:           "lesson",
				TelegramUserID: 99,
				Role:           "student",
				Timezone:       "UTC",
				LeadMinutes:    30,
				Lesson:         &lesson,
			}},
		},
		Logger:       slog.New(slog.NewTextHandler(io.Discard, nil)),
		PollInterval: time.Minute,
	})
	require.NoError(t, err)

	require.NoError(t, b.pollOnce(context.Background()))
	require.Len(t, msg.messages(), 1)
	out := msg.messages()[0]
	assert.Equal(t, int64(99), out.ChatID)
	assert.Contains(t, out.RichMessage.Markdown, "Урок через")
	assert.NotContains(t, out.RichMessage.Markdown, "с Leo")
	assert.NotContains(t, out.RichMessage.Markdown, "**Leo**")
	assert.NotContains(t, out.RichMessage.Markdown, meet)
	kb, ok := out.ReplyMarkup.(*models.InlineKeyboardMarkup)
	require.True(t, ok)
	require.Len(t, kb.InlineKeyboard, 1)
	assert.Equal(t, "Подключиться", kb.InlineKeyboard[0][0].Text)
	assert.Equal(t, meet, kb.InlineKeyboard[0][0].URL)
}

func TestPollOnce_sendFailureDoesNotMarkSent(t *testing.T) {
	start := time.Now().UTC().Add(25 * time.Minute).Truncate(time.Second)
	msg := &mockMessenger{sendErr: errors.New("telegram down")}
	mon := &mockMonitor{due: []tutorapi.DueReminder{dueLesson(start)}}
	b, err := New(Config{
		TelegramClient: msg,
		Monitor:        mon,
		Logger:         slog.New(slog.NewTextHandler(io.Discard, nil)),
		PollInterval:   time.Minute,
	})
	require.NoError(t, err)

	require.Error(t, b.pollOnce(context.Background()))
	assert.Empty(t, mon.markedSent)
}

func TestRunPoll_disabledWaitsForCancel(t *testing.T) {
	b := newTestBot(&mockMessenger{}, &mockMonitor{})
	ctx, cancel := context.WithCancel(context.Background())
	done := make(chan error, 1)
	go func() { done <- b.runPoll(ctx) }()
	time.Sleep(10 * time.Millisecond)
	cancel()
	assert.ErrorIs(t, <-done, context.Canceled)
}
