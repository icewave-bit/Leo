/**
 * Curated timezones: one IANA id per UTC band, ordered west → east.
 * `cities` is the select label enumeration for that band.
 * Keep in sync with server/src/timezones.ts.
 */
export const TIMEZONE_OPTIONS = [
  { id: 'Pacific/Pago_Pago', cities: ['Паго-Паго'], utc: 'UTC−11' },
  { id: 'Pacific/Honolulu', cities: ['Гонолулу'], utc: 'UTC−10' },
  { id: 'America/Anchorage', cities: ['Анкоридж'], utc: 'UTC−9' },
  { id: 'America/Los_Angeles', cities: ['Лос-Анджелес', 'Ванкувер'], utc: 'UTC−8' },
  { id: 'America/Denver', cities: ['Денвер', 'Финикс'], utc: 'UTC−7' },
  { id: 'America/Chicago', cities: ['Чикаго', 'Мехико'], utc: 'UTC−6' },
  { id: 'America/New_York', cities: ['Нью-Йорк', 'Торонто', 'Богота'], utc: 'UTC−5' },
  { id: 'America/Santiago', cities: ['Сантьяго', 'Каракас'], utc: 'UTC−4' },
  { id: 'America/Sao_Paulo', cities: ['Сан-Паулу', 'Буэнос-Айрес'], utc: 'UTC−3' },
  { id: 'Atlantic/Azores', cities: ['Азорские о-ва'], utc: 'UTC−1' },
  { id: 'UTC', cities: ['UTC', 'Лондон', 'Рейкьявик'], utc: 'UTC±0' },
  { id: 'Europe/Berlin', cities: ['Берлин', 'Париж', 'Варшава'], utc: 'UTC+1' },
  { id: 'Europe/Kyiv', cities: ['Киев', 'Хельсинки', 'Каир', 'Йоханнесбург'], utc: 'UTC+2' },
  { id: 'Europe/Moscow', cities: ['Москва', 'Минск', 'Стамбул', 'Найроби'], utc: 'UTC+3' },
  { id: 'Asia/Tehran', cities: ['Тегеран'], utc: 'UTC+3:30' },
  { id: 'Asia/Dubai', cities: ['Дубай', 'Баку'], utc: 'UTC+4' },
  { id: 'Asia/Yekaterinburg', cities: ['Екатеринбург', 'Ташкент'], utc: 'UTC+5' },
  { id: 'Asia/Kolkata', cities: ['Калькутта'], utc: 'UTC+5:30' },
  { id: 'Asia/Kathmandu', cities: ['Катманду'], utc: 'UTC+5:45' },
  { id: 'Asia/Almaty', cities: ['Алматы', 'Дакка'], utc: 'UTC+6' },
  { id: 'Asia/Krasnoyarsk', cities: ['Красноярск', 'Бангкок'], utc: 'UTC+7' },
  { id: 'Asia/Shanghai', cities: ['Шанхай', 'Сингапур', 'Иркутск', 'Перт'], utc: 'UTC+8' },
  { id: 'Asia/Tokyo', cities: ['Токио', 'Сеул', 'Якутск'], utc: 'UTC+9' },
  { id: 'Australia/Adelaide', cities: ['Аделаида'], utc: 'UTC+9:30' },
  { id: 'Australia/Sydney', cities: ['Сидней', 'Владивосток'], utc: 'UTC+10' },
  { id: 'Asia/Magadan', cities: ['Магадан'], utc: 'UTC+11' },
  { id: 'Asia/Kamchatka', cities: ['Камчатка', 'Окленд'], utc: 'UTC+12' },
  { id: 'Pacific/Tongatapu', cities: ['Тонга'], utc: 'UTC+13' },
  { id: 'Pacific/Kiritimati', cities: ['Киритимати'], utc: 'UTC+14' },
] as const;

export type AppTimezone = (typeof TIMEZONE_OPTIONS)[number]['id'];

export const TIMEZONES: readonly AppTimezone[] = TIMEZONE_OPTIONS.map((o) => o.id);

const TIMEZONE_SET = new Set<string>(TIMEZONES);

/** Other IANA zones → the single curated id for that UTC band. */
const ALIASES: Record<string, AppTimezone> = {
  'America/Phoenix': 'America/Denver',
  'America/Edmonton': 'America/Denver',
  'America/Mexico_City': 'America/Chicago',
  'America/Winnipeg': 'America/Chicago',
  'America/Bogota': 'America/New_York',
  'America/Lima': 'America/New_York',
  'America/Guayaquil': 'America/New_York',
  'America/Toronto': 'America/New_York',
  'America/Montreal': 'America/New_York',
  'America/Detroit': 'America/New_York',
  'America/Indiana/Indianapolis': 'America/New_York',
  'America/Cancun': 'America/New_York',
  'America/Caracas': 'America/Santiago',
  'America/Halifax': 'America/Santiago',
  'America/Puerto_Rico': 'America/Santiago',
  'America/Argentina/Buenos_Aires': 'America/Sao_Paulo',
  'Europe/London': 'UTC',
  'Europe/Dublin': 'UTC',
  'Europe/Lisbon': 'UTC',
  'Atlantic/Reykjavik': 'UTC',
  'Etc/UTC': 'UTC',
  'Etc/GMT': 'UTC',
  GMT: 'UTC',
  'Europe/Paris': 'Europe/Berlin',
  'Europe/Warsaw': 'Europe/Berlin',
  'Europe/Amsterdam': 'Europe/Berlin',
  'Europe/Brussels': 'Europe/Berlin',
  'Europe/Vienna': 'Europe/Berlin',
  'Europe/Zurich': 'Europe/Berlin',
  'Europe/Rome': 'Europe/Berlin',
  'Europe/Madrid': 'Europe/Berlin',
  'Europe/Stockholm': 'Europe/Berlin',
  'Europe/Oslo': 'Europe/Berlin',
  'Europe/Copenhagen': 'Europe/Berlin',
  'Europe/Prague': 'Europe/Berlin',
  'Europe/Budapest': 'Europe/Berlin',
  'Europe/Helsinki': 'Europe/Kyiv',
  'Europe/Kiev': 'Europe/Kyiv',
  'Europe/Bucharest': 'Europe/Kyiv',
  'Europe/Sofia': 'Europe/Kyiv',
  'Europe/Riga': 'Europe/Kyiv',
  'Europe/Tallinn': 'Europe/Kyiv',
  'Europe/Vilnius': 'Europe/Kyiv',
  'Europe/Kaliningrad': 'Europe/Kyiv',
  'Africa/Cairo': 'Europe/Kyiv',
  'Africa/Johannesburg': 'Europe/Kyiv',
  'Europe/Minsk': 'Europe/Moscow',
  'Europe/Istanbul': 'Europe/Moscow',
  'Africa/Nairobi': 'Europe/Moscow',
  'Asia/Baku': 'Asia/Dubai',
  'Asia/Tbilisi': 'Asia/Dubai',
  'Asia/Yerevan': 'Asia/Dubai',
  'Europe/Samara': 'Asia/Dubai',
  'Asia/Tashkent': 'Asia/Yekaterinburg',
  'Asia/Oral': 'Asia/Yekaterinburg',
  'Asia/Aqtobe': 'Asia/Yekaterinburg',
  'Asia/Calcutta': 'Asia/Kolkata',
  'Asia/Katmandu': 'Asia/Kathmandu',
  'Asia/Dhaka': 'Asia/Almaty',
  'Asia/Omsk': 'Asia/Almaty',
  'Asia/Qyzylorda': 'Asia/Almaty',
  'Asia/Bangkok': 'Asia/Krasnoyarsk',
  'Asia/Jakarta': 'Asia/Krasnoyarsk',
  'Asia/Saigon': 'Asia/Krasnoyarsk',
  'Asia/Ho_Chi_Minh': 'Asia/Krasnoyarsk',
  'Asia/Novosibirsk': 'Asia/Krasnoyarsk',
  'Asia/Tomsk': 'Asia/Krasnoyarsk',
  'Asia/Barnaul': 'Asia/Krasnoyarsk',
  'Asia/Novokuznetsk': 'Asia/Krasnoyarsk',
  'Asia/Singapore': 'Asia/Shanghai',
  'Asia/Hong_Kong': 'Asia/Shanghai',
  'Asia/Taipei': 'Asia/Shanghai',
  'Asia/Macau': 'Asia/Shanghai',
  'Asia/Chongqing': 'Asia/Shanghai',
  'Asia/Harbin': 'Asia/Shanghai',
  'Asia/Urumqi': 'Asia/Shanghai',
  'Asia/Manila': 'Asia/Shanghai',
  'Asia/Kuala_Lumpur': 'Asia/Shanghai',
  'Asia/Irkutsk': 'Asia/Shanghai',
  'Australia/Perth': 'Asia/Shanghai',
  'Asia/Seoul': 'Asia/Tokyo',
  'Asia/Yakutsk': 'Asia/Tokyo',
  'Asia/Khandyga': 'Asia/Tokyo',
  'Asia/Ust-Nera': 'Asia/Tokyo',
  'Asia/Vladivostok': 'Australia/Sydney',
  'Australia/Melbourne': 'Australia/Sydney',
  'Australia/Brisbane': 'Australia/Sydney',
  'Australia/Hobart': 'Australia/Sydney',
  'Asia/Sakhalin': 'Asia/Magadan',
  'Asia/Srednekolymsk': 'Asia/Magadan',
  'Pacific/Auckland': 'Asia/Kamchatka',
  'Pacific/Fiji': 'Asia/Kamchatka',
  'Asia/Anadyr': 'Asia/Kamchatka',
  'America/Vancouver': 'America/Los_Angeles',
  'America/Tijuana': 'America/Los_Angeles',
  'America/Seattle': 'America/Los_Angeles',
};

export function isAppTimezone(value: string): value is AppTimezone {
  return TIMEZONE_SET.has(value);
}

export function timezoneOptionLabel(timezone: string): string {
  const option = TIMEZONE_OPTIONS.find((o) => o.id === timezone);
  if (option) return `${option.utc} · ${option.cities.join(', ')}`;
  return timezone;
}

/** UTC offset of `timezone` at `now`, in minutes. */
export function timezoneOffsetMinutes(timezone: string, now: Date = new Date()): number | null {
  try {
    const parts = new Intl.DateTimeFormat('en-US', {
      timeZone: timezone,
      timeZoneName: 'longOffset',
    }).formatToParts(now);
    const raw = parts.find((p) => p.type === 'timeZoneName')?.value;
    if (!raw) return null;
    if (raw === 'GMT' || raw === 'UTC') return 0;
    const m = /(?:GMT|UTC)([+-])(\d{1,2})(?::(\d{2}))?/.exec(raw);
    if (!m) return null;
    const sign = m[1] === '-' ? -1 : 1;
    return sign * (Number(m[2]) * 60 + Number(m[3] ?? 0));
  } catch {
    return null;
  }
}

/** Closest curated zone by current UTC offset (ties → earlier / more western entry). */
export function nearestAppTimezone(timezone: string, now: Date = new Date()): AppTimezone {
  const want = timezoneOffsetMinutes(timezone, now);
  if (want == null) return 'UTC';
  let best: AppTimezone = 'UTC';
  let bestDist = Number.POSITIVE_INFINITY;
  for (const id of TIMEZONES) {
    const got = timezoneOffsetMinutes(id, now);
    if (got == null) continue;
    const dist = Math.abs(got - want);
    if (dist < bestDist) {
      best = id;
      bestDist = dist;
    }
  }
  return best;
}

/** Keep a catalog value; map aliases; otherwise pick the nearest curated city. */
export function resolveAppTimezone(
  value: string | null | undefined,
  fallback: string = 'UTC',
): AppTimezone {
  if (value && isAppTimezone(value)) return value;
  if (value && ALIASES[value]) return ALIASES[value]!;
  if (value && timezoneOffsetMinutes(value) != null) return nearestAppTimezone(value);
  if (isAppTimezone(fallback)) return fallback;
  if (ALIASES[fallback]) return ALIASES[fallback]!;
  if (fallback && timezoneOffsetMinutes(fallback) != null) return nearestAppTimezone(fallback);
  return 'UTC';
}

/** Map a detected / legacy zone onto the curated list. */
export function coerceAppTimezone(value: string | null | undefined): AppTimezone {
  return resolveAppTimezone(value, 'UTC');
}
