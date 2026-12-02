import { useEffect, useMemo, useRef } from "react";
import { useRadioKeyboard } from "../../hooks/useRadioKeyboard";

/** Tira de días. Los días sin horarios libres se atenúan. */
export function DateStripPicker({ days = [], selectedDate, onSelect, countsByDay }) {
  const selectedRef = useRef(null);
  const ids = useMemo(() => days.map((d) => d.iso), [days]);
  const onKeyDown = useRadioKeyboard(ids, selectedDate, onSelect);

  useEffect(() => {
    selectedRef.current?.scrollIntoView({
      inline: "center",
      block: "nearest",
      behavior: "smooth",
    });
  }, [selectedDate]);

  return (
    <div
      role="radiogroup"
      aria-label="Día"
      className="no-scrollbar -mx-4 flex gap-2 overflow-x-auto px-4 pb-1"
      onKeyDown={onKeyDown}
    >
      {days.map((day) => {
        const selected = day.iso === selectedDate;
        const count = countsByDay?.get(day.iso);
        const full = count === 0;
        return (
          <button
            key={day.iso}
            ref={selected ? selectedRef : null}
            type="button"
            role="radio"
            aria-checked={selected}
            tabIndex={selected || (!selectedDate && day.iso === ids[0]) ? 0 : -1}
            aria-label={`${day.weekday} ${day.day} de ${day.month}${full ? ", sin horarios" : ""}`}
            onClick={() => onSelect(day.iso)}
            className={`flex w-[58px] shrink-0 flex-col items-center rounded-2xl border py-2 transition ${
              selected
                ? "border-accent bg-accent text-accent-fg"
                : full
                  ? "border-line bg-transparent text-muted/60"
                  : "border-line bg-surface text-fg hover:border-muted/50"
            }`}
          >
            <span className="text-[11px] font-medium capitalize">
              {day.isToday ? "Hoy" : day.isTomorrow ? "Mañana" : day.weekday}
            </span>
            <span className="text-lg font-bold leading-tight tabular-nums">{day.day}</span>
            <span className="text-[10px] capitalize opacity-80">{day.month}</span>
            <span
              aria-hidden
              className={`mt-1 h-1 w-1 rounded-full ${
                selected ? "bg-accent-fg/60" : full ? "bg-transparent" : "bg-ok"
              }`}
            />
          </button>
        );
      })}
    </div>
  );
}
