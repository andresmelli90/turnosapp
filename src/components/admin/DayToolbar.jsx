import { useRef } from "react";
import {
  CalendarDays,
  ChevronLeft,
  ChevronRight,
  CalendarCheck2,
  Ban,
  Settings2,
} from "lucide-react";
import { formatDisplayDate } from "../../lib/dates";

const navButton =
  "inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-line/80 bg-surface text-muted shadow-sm transition-all hover:border-accent/50 hover:bg-bg hover:text-fg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/50";

export function DayToolbar({
  selectedDate,
  todayIso,
  tomorrowIso,
  onChange,
  onShift,
  filters,
  activeFilter,
  onFilter,
  dayCount = 0,
  onCancelDay,
  onOpenSettings,
}) {
  const dateInputRef = useRef(null);

  function openPicker() {
    const input = dateInputRef.current;
    if (!input) return;
    try {
      input.showPicker();
    } catch {
      input.focus();
      input.click();
    }
  }

  const quick = (iso, label, Icon) => {
    const active = selectedDate === iso;

    return (
      <button
        key={iso}
        type="button"
        onClick={() => onChange(iso)}
        aria-pressed={active}
        className={`inline-flex min-h-10 items-center justify-center gap-1.5 rounded-xl px-3 py-2 text-xs font-bold transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/50 ${
          active
            ? "bg-accent text-accent-fg shadow-sm shadow-accent/20"
            : "border border-line/80 bg-surface text-muted hover:border-accent/40 hover:text-fg"
        }`}
      >
        {Icon && <Icon className="h-3.5 w-3.5" aria-hidden />}
        {label}
      </button>
    );
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-col gap-3 xl:flex-row xl:items-center xl:justify-between">
        <div className="flex flex-wrap items-center gap-2">
          <div className="mr-1 flex items-center gap-2 text-xs font-bold text-muted">
            <CalendarDays className="h-4 w-4 text-accent-text" aria-hidden />
            <span>Ver agenda</span>
          </div>

          <div className="flex items-center gap-1.5">
            <button type="button" onClick={() => onShift(-1)} aria-label="Día anterior" className={navButton}>
              <ChevronLeft className="h-4 w-4" aria-hidden />
            </button>

            <button
              type="button"
              onClick={openPicker}
              aria-label={`Elegir fecha. Fecha actual seleccionada: ${formatDisplayDate(selectedDate)}`}
              className="group relative inline-flex min-h-10 items-center gap-2 rounded-xl border border-line/80 bg-bg/70 px-3.5 py-2 text-fg shadow-sm transition hover:border-accent/60 hover:bg-surface focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/50"
            >
              <CalendarDays className="h-4 w-4 text-accent-text" aria-hidden />
              <span className="text-xs font-bold tabular-nums">{formatDisplayDate(selectedDate)}</span>
              <input
                ref={dateInputRef}
                type="date"
                value={selectedDate}
                tabIndex={-1}
                aria-label="Elegir fecha"
                onChange={(e) => e.target.value && onChange(e.target.value)}
                className="pointer-events-none absolute inset-0 h-full w-full opacity-0"
              />
            </button>

            <button type="button" onClick={() => onShift(1)} aria-label="Día siguiente" className={navButton}>
              <ChevronRight className="h-4 w-4" aria-hidden />
            </button>
          </div>

          <div className="flex items-center gap-1.5">
            {quick(todayIso, "Hoy", CalendarCheck2)}
            {quick(tomorrowIso, "Mañana")}
          </div>

          {dayCount > 0 && typeof onCancelDay === "function" && (
            <button
              type="button"
              onClick={onCancelDay}
              className="inline-flex min-h-10 items-center justify-center gap-1.5 rounded-xl border border-bad/35 bg-bad-soft/40 px-3 py-2 text-xs font-bold text-bad transition hover:border-bad/60 hover:bg-bad-soft focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-bad/40"
            >
              <Ban className="h-3.5 w-3.5" aria-hidden />
              Cancelar todos ({dayCount})
            </button>
          )}
        </div>

        <div className="flex items-center gap-2 xl:justify-end">
          {Array.isArray(filters) && filters.length > 0 && (
            <>
              <span className="hidden text-[11px] font-semibold uppercase tracking-wider text-muted sm:inline">
                Filtrar:
              </span>
              <div
                role="tablist"
                aria-label="Filtrar por seña"
                className="no-scrollbar flex max-w-full items-center gap-1.5 overflow-x-auto rounded-xl bg-bg/70 p-1 sm:w-auto"
              >
                {filters.map((tab) => {
                  const active = activeFilter === tab.id;

                  return (
                    <button
                      key={tab.id}
                      role="tab"
                      aria-selected={active}
                      type="button"
                      onClick={() => onFilter(tab.id)}
                      className={`inline-flex min-h-9 shrink-0 items-center gap-2 rounded-lg px-3 py-1.5 text-xs font-bold transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/50 ${
                        active
                          ? "bg-surface text-fg shadow-sm ring-1 ring-line/70"
                          : "text-muted hover:bg-surface/70 hover:text-fg"
                      }`}
                    >
                      {tab.label}
                      <span
                        className={`min-w-5 rounded-md px-1.5 py-0.5 text-center text-[10px] font-bold tabular-nums ${
                          active ? "bg-accent/15 text-accent-text" : "bg-surface-2 text-muted"
                        }`}
                      >
                        {tab.count}
                      </span>
                    </button>
                  );
                })}
              </div>
            </>
          )}

          {typeof onOpenSettings === "function" && (
            <button
              type="button"
              onClick={onOpenSettings}
              aria-label="Preferencias del calendario"
              title="Preferencias del calendario"
              className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-line/80 bg-surface text-muted shadow-sm transition hover:border-accent/50 hover:bg-bg hover:text-accent-text focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/50"
            >
              <Settings2 className="h-4 w-4" aria-hidden />
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
