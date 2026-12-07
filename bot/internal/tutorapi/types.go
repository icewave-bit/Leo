package tutorapi

type Error struct {
	Status  int
	Code    string
	Message string
}

func (e *Error) Error() string {
	if e.Code != "" {
		return e.Code + ": " + e.Message
	}
	return e.Message
}

func (e *Error) NotLinked() bool {
	return e.Code == "TELEGRAM_NOT_LINKED"
}

func (e *Error) NotFound() bool {
	return e.Code == "NOT_FOUND" || e.Status == 404
}

type LinkInput struct {
	Code             string
	TelegramUserID   int64
	TelegramUsername string
}

type StudentRegisterInput struct {
	TelegramUserID   int64
	TelegramUsername string
}

type TelegramNotify struct {
	Enabled          bool     `json:"enabled"`
	LeadMinutes      int      `json:"leadMinutes"` // 5 | 10 | 15 | 30 | 60
	Silent           bool     `json:"silent"`
	Lessons          bool     `json:"lessons"`
	Personal         bool     `json:"personal"`
	PersonalGroupIds []string `json:"personalGroupIds"`
}

type Tutor struct {
	ID               string         `json:"id"`
	Name             string         `json:"name"`
	Timezone         string         `json:"timezone"`
	TelegramLinked   bool           `json:"telegramLinked"`
	TelegramUsername *string        `json:"telegramUsername"`
	TelegramNotify   TelegramNotify `json:"telegramNotify"`
}

type Lesson struct {
	ID            string  `json:"id"`
	StartUTC      string  `json:"startUtc"`
	DurationMin   int     `json:"durationMin"`
	Status        string  `json:"status"`
	Paid          bool    `json:"paid"`
	Unpaid        bool    `json:"unpaid"`
	StudentName   string  `json:"studentName"`
	AcademicUnits int     `json:"academicUnits"`
	MeetURL       *string `json:"meetUrl"`
}

type PersonalEvent struct {
	ID          string `json:"id"`
	GroupID     string `json:"groupId"`
	GroupName   string `json:"groupName"`
	Title       string `json:"title"`
	StartUTC    string `json:"startUtc"`
	DurationMin int    `json:"durationMin"`
}

type LessonRescheduleSlot struct {
	Weekdays     []int `json:"weekdays"`
	StartMinutes int   `json:"startMinutes"`
}

type LessonReschedule struct {
	ID           string                 `json:"id"`
	LessonID     string                 `json:"lessonId"`
	FromStartUTC string                 `json:"fromStartUtc"`
	ToStartUTC   string                 `json:"toStartUtc"`
	StudentName  string                 `json:"studentName"`
	Charged      bool                   `json:"charged"`
	MeetURL      *string                `json:"meetUrl"`
	Series       []LessonRescheduleSlot `json:"series,omitempty"`
}

type LessonCreated struct {
	ID          string                 `json:"id"`
	LessonID    string                 `json:"lessonId"`
	StartUTC    string                 `json:"startUtc"`
	StudentName string                 `json:"studentName"`
	MeetURL     *string                `json:"meetUrl"`
	Series      []LessonRescheduleSlot `json:"series,omitempty"`
}

type LessonDeleted struct {
	ID              string `json:"id"`
	LessonID        string `json:"lessonId"`
	StartUTC        string `json:"startUtc"`
	StudentName     string `json:"studentName"`
	Charged         bool   `json:"charged"`
	CancelFollowing bool   `json:"cancelFollowing,omitempty"`
}

type VacationRemovedLesson struct {
	StudentName string `json:"studentName"`
	StartUTC    string `json:"startUtc"`
}

type VacationRemovedEvent struct {
	Title    string `json:"title"`
	StartUTC string `json:"startUtc"`
}

type Vacation struct {
	ID              string                  `json:"id"`
	VacationID      string                  `json:"vacationId"`
	Scope           string                  `json:"scope"`
	StudentName     string                  `json:"studentName"`
	StartDate       string                  `json:"startDate"`
	EndDate         string                  `json:"endDate"`
	RemovedStarts   []string                `json:"removedStarts"`
	UnchangedStarts []string                `json:"unchangedStarts"`
	RemovedLessons  []VacationRemovedLesson `json:"removedLessons"`
	RemovedEvents   []VacationRemovedEvent  `json:"removedEvents"`
	NextStartUTC    *string                 `json:"nextStartUtc"`
}

type VacationCancelled struct {
	ID               string `json:"id"`
	VacationID       string `json:"vacationId"`
	Scope            string `json:"scope"`
	StudentName      string `json:"studentName"`
	RestoredFromDate string `json:"restoredFromDate"`
}

type DstChange struct {
	ID             string `json:"id"`
	TransitionAt   string `json:"transitionAt"`
	Zone           string `json:"zone"`
	FromOffsetMin  int    `json:"fromOffsetMin"`
	ToOffsetMin    int    `json:"toOffsetMin"`
	OtherPartyName string `json:"otherPartyName"`
	ZoneOwner      string `json:"zoneOwner"` // "self" | "other"
}

type DueReminder struct {
	Kind              string             `json:"kind"`
	TelegramUserID    int64              `json:"telegramUserId"`
	Role              string             `json:"role"`
	Timezone          string             `json:"timezone"`
	LeadMinutes       int                `json:"leadMinutes"`
	Silent            bool               `json:"silent"`
	Lesson            *Lesson            `json:"lesson,omitempty"`
	Event             *PersonalEvent     `json:"event,omitempty"`
	Reschedule        *LessonReschedule  `json:"reschedule,omitempty"`
	Created           *LessonCreated     `json:"created,omitempty"`
	Deleted           *LessonDeleted     `json:"deleted,omitempty"`
	Vacation          *Vacation          `json:"vacation,omitempty"`
	VacationCancelled *VacationCancelled `json:"vacationCancelled,omitempty"`
	Dst               *DstChange         `json:"dst,omitempty"`
}

type SentReminder struct {
	TelegramUserID int64  `json:"telegramUserId"`
	Kind           string `json:"kind"`
	EntityID       string `json:"entityId"`
}

type Schedule struct {
	Timezone     string          `json:"timezone"`
	WeekStartsOn string          `json:"weekStartsOn"`
	From         string          `json:"from"`
	To           string          `json:"to"`
	Lessons      []Lesson        `json:"lessons"`
	Events       []PersonalEvent `json:"events"`
}

type Student struct {
	ID               string   `json:"id"`
	Name             string   `json:"name"`
	Currency         string   `json:"currency"`
	BalanceKind      string   `json:"balanceKind"`
	Prepaid          float64  `json:"prepaid"`
	Debt             float64  `json:"debt"`
	OpenLessonDebt   float64  `json:"openLessonDebt"`
	Rate             *float64 `json:"rate"`
	BillingStudentID *string  `json:"billingStudentId"`
	BillingPayerName *string  `json:"billingPayerName"`
}

type StudentBalance struct {
	Name           string  `json:"name"`
	BalanceKind    string  `json:"balanceKind"`
	Currency       string  `json:"currency"`
	Prepaid        float64 `json:"prepaid"`
	Debt           float64 `json:"debt"`
	OpenLessonDebt float64 `json:"openLessonDebt"`
	BillingShared  bool    `json:"billingShared"`
}

type BotStudent struct {
	ID               string         `json:"id"`
	Name             string         `json:"name"`
	TutorName        string         `json:"tutorName"`
	Timezone         string         `json:"timezone"`
	TelegramUsername *string        `json:"telegramUsername"`
	Balance          StudentBalance `json:"balance"`
}

// OpenSlotRange is in minutes from local midnight of OpenSlots.Timezone; EndMinutes is exclusive.
type OpenSlotRange struct {
	StartMinutes int `json:"startMinutes"`
	EndMinutes   int `json:"endMinutes"`
}

type OpenSlotsDay struct {
	Date    string          `json:"date"`
	Weekday int             `json:"weekday"`
	Ranges  []OpenSlotRange `json:"ranges"`
}

type OpenSlots struct {
	Timezone     string         `json:"timezone"`
	WeekStartsOn string         `json:"weekStartsOn"`
	From         string         `json:"from"`
	To           string         `json:"to"`
	Days         []OpenSlotsDay `json:"days"`
}
