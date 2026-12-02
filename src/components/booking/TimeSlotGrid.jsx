import { useMemo } from "react";
import { CalendarSearch } from "lucide-react";
import { dayPart } from "../../lib/dates";
import { useRadioKeyboard } from "../../hooks/useRadioKeyboard";

const ORDER = ["Mañana", "Tarde", "Noche"];

export function TimeSlotGrid({
  slots = [],
  selectedSlot,
  onSelect,
  nextAvailable,
  onJumpToNext,
  disabledReason,
}) {
  const onKeyDown = useRadioKeyboard(slots, selectedSlot, onSelect);
  const groups = useMemo(
    () =>
      ORDER.map((name) => ({
        name,
        items: slots.filter((s) => dayPart(s) === name),
      })).filter((g) => g.items.length),
    [slots]
  );

  if (disabledReason) {
    return (
      <p className="rounded-2xl border border-dashed border-line p-4 text-center text-xs text-muted">
        {disabledReason}
      </p>
    );
  }

  if (slots.length === 0) {
    return (
      <div className="space-y-3 rounded-2xl border border-dashed border-line p-4 text-center">
        <p className="text-sm text-muted">No quedan horarios libres para este día.</p>
        {nextAvailable && (
          <button
            type="button"
            onClick={onJumpToNext}
            className="inline-flex items-center gap-1.5 rounded-xl bg-accent px-3.5 py-2 text-xs font-semibold text-accent-fg"
          >
            <CalendarSearch className="h-3.5 w-3.5" aria-hidden /> Ver {nextAvailable.label}
          </button>
        )}
      </div>
    );
  }

  return (
    <div className="space-y-3.5" onKeyDown={onKeyDown}>
      {groups.map((group) => (
        <div key={group.name} className="space-y-1.5">
          <p className="text-[11px] font-semibold uppercase tracking-wider text-muted">
            {group.name}
          </p>
          <div
            className="grid grid-cols-3 gap-2 sm:grid-cols-4"
            role="radiogroup"
            aria-label={`Horarios de la ${group.name.toLowerCase()}`}
          >
            {group.items.map((slot) => {
              const selected = slot === selectedSlot;
              return (
                <button
                  key={slot}
                  type="button"
                  role="radio"
                  aria-checked={selected}
                  tabIndex={selected || (!selectedSlot && slot === slots[0]) ? 0 : -1}
                  onClick={() => onSelect(slot)}
                  className={`min-h-11 rounded-xl border py-2.5 text-sm font-semibold tabular-nums transition active:scale-95 ${
                    selected
                      ? "border-accent bg-accent text-accent-fg"
                      : "border-line bg-surface text-fg hover:border-muted/50"
                  }`}
                >
                  {slot}
                </button>
              );
            })}
          </div>
        </div>
      ))}
    </div>
  );
}
