import {
  TIMEZONE_OPTIONS,
  coerceAppTimezone,
  timezoneOptionLabel,
  type AppTimezone,
} from '../utils/timezones';

export interface TimezoneSelectProps {
  value: string;
  onChange: (timezone: AppTimezone) => void;
  id?: string;
  disabled?: boolean;
  /** Include a legacy value that is not in the catalog so the current row stays selectable. */
  allowLegacyValue?: boolean;
}

/** Single selector for tutor and student timezones — curated cities ordered by UTC offset. */
export function TimezoneSelect({
  value,
  onChange,
  id,
  disabled,
  allowLegacyValue = true,
}: TimezoneSelectProps) {
  const selected = coerceAppTimezone(value);
  const showLegacy = allowLegacyValue && value !== selected && value.length > 0;

  return (
    <select
      id={id}
      className="field__control"
      value={showLegacy ? value : selected}
      disabled={disabled}
      onChange={(e) => onChange(coerceAppTimezone(e.target.value))}
    >
      {showLegacy ? (
        <option value={value}>{timezoneOptionLabel(value)} (устарело)</option>
      ) : null}
      {TIMEZONE_OPTIONS.map((tz) => (
        <option key={tz.id} value={tz.id}>
          {timezoneOptionLabel(tz.id)}
        </option>
      ))}
    </select>
  );
}
