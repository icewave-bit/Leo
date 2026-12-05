-- Point tutors.timezone and students.tz at the curated catalog.
-- Lesson instants, recurring wall-clock minutes, vacations, and payments are left as stored.
-- Mapping matches coerceAppTimezone: keep a catalog id, apply a known alias, else the nearest
-- current offset, else UTC. Rows that already use a catalog id are not rewritten.

-- migrate-tz:functions
CREATE OR REPLACE FUNCTION app_tz_offset_minutes(tz text, at_time timestamptz)
RETURNS integer
LANGUAGE plpgsql
AS $$
BEGIN
  RETURN ROUND(
    EXTRACT(EPOCH FROM ((at_time AT TIME ZONE tz) - (at_time AT TIME ZONE 'UTC'))) / 60
  )::integer;
EXCEPTION
  WHEN invalid_parameter_value THEN
    RETURN NULL;
END;
$$;

CREATE OR REPLACE FUNCTION coerce_app_timezone(raw text)
RETURNS text
LANGUAGE plpgsql
AS $$
DECLARE
  value text := btrim(raw);
  catalog text[] := ARRAY[
    'Pacific/Pago_Pago', 'Pacific/Honolulu', 'America/Anchorage', 'America/Los_Angeles',
    'America/Denver', 'America/Chicago', 'America/New_York', 'America/Santiago',
    'America/Sao_Paulo', 'Atlantic/Azores', 'UTC', 'Europe/Berlin', 'Europe/Kyiv',
    'Europe/Moscow', 'Asia/Tehran', 'Asia/Dubai', 'Asia/Yekaterinburg', 'Asia/Kolkata',
    'Asia/Kathmandu', 'Asia/Almaty', 'Asia/Krasnoyarsk', 'Asia/Shanghai', 'Asia/Tokyo',
    'Australia/Adelaide', 'Australia/Sydney', 'Asia/Magadan', 'Asia/Kamchatka',
    'Pacific/Tongatapu', 'Pacific/Kiritimati'
  ];
  aliases jsonb := '{
    "America/Phoenix": "America/Denver",
    "America/Edmonton": "America/Denver",
    "America/Mexico_City": "America/Chicago",
    "America/Winnipeg": "America/Chicago",
    "America/Bogota": "America/New_York",
    "America/Lima": "America/New_York",
    "America/Guayaquil": "America/New_York",
    "America/Toronto": "America/New_York",
    "America/Montreal": "America/New_York",
    "America/Detroit": "America/New_York",
    "America/Indiana/Indianapolis": "America/New_York",
    "America/Cancun": "America/New_York",
    "America/Caracas": "America/Santiago",
    "America/Halifax": "America/Santiago",
    "America/Puerto_Rico": "America/Santiago",
    "America/Argentina/Buenos_Aires": "America/Sao_Paulo",
    "Europe/London": "UTC",
    "Europe/Dublin": "UTC",
    "Europe/Lisbon": "UTC",
    "Atlantic/Reykjavik": "UTC",
    "Etc/UTC": "UTC",
    "Etc/GMT": "UTC",
    "GMT": "UTC",
    "Europe/Paris": "Europe/Berlin",
    "Europe/Warsaw": "Europe/Berlin",
    "Europe/Amsterdam": "Europe/Berlin",
    "Europe/Brussels": "Europe/Berlin",
    "Europe/Vienna": "Europe/Berlin",
    "Europe/Zurich": "Europe/Berlin",
    "Europe/Rome": "Europe/Berlin",
    "Europe/Madrid": "Europe/Berlin",
    "Europe/Stockholm": "Europe/Berlin",
    "Europe/Oslo": "Europe/Berlin",
    "Europe/Copenhagen": "Europe/Berlin",
    "Europe/Prague": "Europe/Berlin",
    "Europe/Budapest": "Europe/Berlin",
    "Europe/Helsinki": "Europe/Kyiv",
    "Europe/Kiev": "Europe/Kyiv",
    "Europe/Bucharest": "Europe/Kyiv",
    "Europe/Sofia": "Europe/Kyiv",
    "Europe/Riga": "Europe/Kyiv",
    "Europe/Tallinn": "Europe/Kyiv",
    "Europe/Vilnius": "Europe/Kyiv",
    "Europe/Kaliningrad": "Europe/Kyiv",
    "Africa/Cairo": "Europe/Kyiv",
    "Africa/Johannesburg": "Europe/Kyiv",
    "Europe/Minsk": "Europe/Moscow",
    "Europe/Istanbul": "Europe/Moscow",
    "Africa/Nairobi": "Europe/Moscow",
    "Asia/Baku": "Asia/Dubai",
    "Asia/Tbilisi": "Asia/Dubai",
    "Asia/Yerevan": "Asia/Dubai",
    "Europe/Samara": "Asia/Dubai",
    "Asia/Tashkent": "Asia/Yekaterinburg",
    "Asia/Oral": "Asia/Yekaterinburg",
    "Asia/Aqtobe": "Asia/Yekaterinburg",
    "Asia/Calcutta": "Asia/Kolkata",
    "Asia/Katmandu": "Asia/Kathmandu",
    "Asia/Dhaka": "Asia/Almaty",
    "Asia/Omsk": "Asia/Almaty",
    "Asia/Qyzylorda": "Asia/Almaty",
    "Asia/Bangkok": "Asia/Krasnoyarsk",
    "Asia/Jakarta": "Asia/Krasnoyarsk",
    "Asia/Saigon": "Asia/Krasnoyarsk",
    "Asia/Ho_Chi_Minh": "Asia/Krasnoyarsk",
    "Asia/Novosibirsk": "Asia/Krasnoyarsk",
    "Asia/Tomsk": "Asia/Krasnoyarsk",
    "Asia/Barnaul": "Asia/Krasnoyarsk",
    "Asia/Novokuznetsk": "Asia/Krasnoyarsk",
    "Asia/Singapore": "Asia/Shanghai",
    "Asia/Hong_Kong": "Asia/Shanghai",
    "Asia/Taipei": "Asia/Shanghai",
    "Asia/Macau": "Asia/Shanghai",
    "Asia/Chongqing": "Asia/Shanghai",
    "Asia/Harbin": "Asia/Shanghai",
    "Asia/Urumqi": "Asia/Shanghai",
    "Asia/Manila": "Asia/Shanghai",
    "Asia/Kuala_Lumpur": "Asia/Shanghai",
    "Asia/Irkutsk": "Asia/Shanghai",
    "Australia/Perth": "Asia/Shanghai",
    "Asia/Seoul": "Asia/Tokyo",
    "Asia/Yakutsk": "Asia/Tokyo",
    "Asia/Khandyga": "Asia/Tokyo",
    "Asia/Ust-Nera": "Asia/Tokyo",
    "Asia/Vladivostok": "Australia/Sydney",
    "Australia/Melbourne": "Australia/Sydney",
    "Australia/Brisbane": "Australia/Sydney",
    "Australia/Hobart": "Australia/Sydney",
    "Asia/Sakhalin": "Asia/Magadan",
    "Asia/Srednekolymsk": "Asia/Magadan",
    "Pacific/Auckland": "Asia/Kamchatka",
    "Pacific/Fiji": "Asia/Kamchatka",
    "Asia/Anadyr": "Asia/Kamchatka",
    "America/Vancouver": "America/Los_Angeles",
    "America/Tijuana": "America/Los_Angeles",
    "America/Seattle": "America/Los_Angeles"
  }'::jsonb;
  mapped text;
  want integer;
  best text := 'UTC';
  best_dist integer := 2147483647;
  dist integer;
  got integer;
  id text;
BEGIN
  IF value IS NULL OR value = '' THEN
    RETURN 'UTC';
  END IF;
  IF value = ANY (catalog) THEN
    RETURN value;
  END IF;
  mapped := aliases ->> value;
  IF mapped IS NOT NULL THEN
    RETURN mapped;
  END IF;
  want := app_tz_offset_minutes(value, now());
  IF want IS NULL THEN
    RETURN 'UTC';
  END IF;
  FOREACH id IN ARRAY catalog LOOP
    got := app_tz_offset_minutes(id, now());
    IF got IS NULL THEN
      CONTINUE;
    END IF;
    dist := abs(got - want);
    IF dist < best_dist THEN
      best := id;
      best_dist := dist;
    END IF;
  END LOOP;
  RETURN best;
END;
$$;
-- migrate-tz:rewrite

UPDATE tutors
SET timezone = coerce_app_timezone(timezone)
WHERE timezone IS DISTINCT FROM coerce_app_timezone(timezone);

UPDATE students
SET tz = coerce_app_timezone(tz)
WHERE tz IS DISTINCT FROM coerce_app_timezone(tz);

ALTER TABLE tutors
  DROP CONSTRAINT IF EXISTS tutors_timezone_check;

ALTER TABLE tutors
  ADD CONSTRAINT tutors_timezone_check
  CHECK (timezone IN (
    'Pacific/Pago_Pago', 'Pacific/Honolulu', 'America/Anchorage', 'America/Los_Angeles',
    'America/Denver', 'America/Chicago', 'America/New_York', 'America/Santiago',
    'America/Sao_Paulo', 'Atlantic/Azores', 'UTC', 'Europe/Berlin', 'Europe/Kyiv',
    'Europe/Moscow', 'Asia/Tehran', 'Asia/Dubai', 'Asia/Yekaterinburg', 'Asia/Kolkata',
    'Asia/Kathmandu', 'Asia/Almaty', 'Asia/Krasnoyarsk', 'Asia/Shanghai', 'Asia/Tokyo',
    'Australia/Adelaide', 'Australia/Sydney', 'Asia/Magadan', 'Asia/Kamchatka',
    'Pacific/Tongatapu', 'Pacific/Kiritimati'
  ));

ALTER TABLE students
  DROP CONSTRAINT IF EXISTS students_tz_check;

ALTER TABLE students
  ADD CONSTRAINT students_tz_check
  CHECK (tz IN (
    'Pacific/Pago_Pago', 'Pacific/Honolulu', 'America/Anchorage', 'America/Los_Angeles',
    'America/Denver', 'America/Chicago', 'America/New_York', 'America/Santiago',
    'America/Sao_Paulo', 'Atlantic/Azores', 'UTC', 'Europe/Berlin', 'Europe/Kyiv',
    'Europe/Moscow', 'Asia/Tehran', 'Asia/Dubai', 'Asia/Yekaterinburg', 'Asia/Kolkata',
    'Asia/Kathmandu', 'Asia/Almaty', 'Asia/Krasnoyarsk', 'Asia/Shanghai', 'Asia/Tokyo',
    'Australia/Adelaide', 'Australia/Sydney', 'Asia/Magadan', 'Asia/Kamchatka',
    'Pacific/Tongatapu', 'Pacific/Kiritimati'
  ));

DROP FUNCTION coerce_app_timezone(text);
DROP FUNCTION app_tz_offset_minutes(text, timestamptz);
