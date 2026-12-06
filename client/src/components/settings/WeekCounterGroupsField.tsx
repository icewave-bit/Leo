import type { PersonalEventGroup } from '../../api/types';

export function WeekCounterGroupsField({
  groups,
  selectedIds,
  disabled,
  onChange,
}: {
  groups: PersonalEventGroup[];
  selectedIds: readonly string[];
  disabled?: boolean;
  onChange: (ids: string[]) => void;
}) {
  if (groups.length === 0) return null;

  const selected = new Set(selectedIds);

  return (
    <div className="week-counter-groups" role="group" aria-label="Группы в счётчике недели">
      {groups.map((group) => {
        const checked = selected.has(group.id);
        return (
          <label key={group.id} className="week-counter-groups__check">
            <input
              type="checkbox"
              checked={checked}
              disabled={disabled}
              onChange={() => {
                const next = checked
                  ? selectedIds.filter((id) => id !== group.id)
                  : [...selectedIds, group.id];
                onChange([...next]);
              }}
            />
            <span
              className="week-counter-groups__swatch"
              style={{ background: group.color }}
              aria-hidden="true"
            />
            <span>{group.name}</span>
          </label>
        );
      })}
    </div>
  );
}
