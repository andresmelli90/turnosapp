import { useMemo } from "react";
import { ChevronLeft, ChevronRight, Plus } from "lucide-react";
import { getMonthGrid } from "../../lib/dates";

const WEEKDAYS = ["L", "M", "X", "J", "V", "S", "D"];
const WEEKDAYS_SM = ["lun", "mar", "mié", "jue", "vie", "sáb", "dom"];

export function MonthCalendarView({
  selectedDate,
  todayIso,
  appointments,
  loading,
  onSelectDate,
  onOpenWeek,
  onAddDay,
  onShiftMonth,
}) {
  const grid = useMemo(() => getMonthGrid(selectedDate), [selectedDate]);

  const byDate = useMemo(() => {
    const map = new Map();
    for (const a of appointments) {
      if (!map.has(a.date)) map.set(a.date, []);
      map.get(a.date).push(a);
    }
    for (const list of map.values()) {
      list.sort((x, y) => x.start_time.localeCompare(y.start_time));
    }
    return map;
  }, [appointments]);

  const monthTitle =
    grid.monthLabel?.charAt(0).toUpperCase() + grid.monthLabel?.slice(1) || "";

  return (
    <section className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => onShiftMonth(-1)}
            aria-label="Mes anterior"
            className="inline-flex h-10 w-10 items-center justify-center rounded-xl border border-line bg-surface text-muted hover:text-fg"
          >
            <ChevronLeft className="h-4 w-4" />
          </button>
          <button
            type="button"
            onClick={() => onShiftMonth(1)}
            aria-label="Mes siguiente"
            className="inline-flex h-10 w-10 items-center justify-center rounded-xl border border-line bg-surface text-muted hover:text-fg"
          >
            <ChevronRight className="h-4 w-4" />
          </button>
          <p className="ml-1 text-sm font-bold capitalize text-fg">{monthTitle}</p>
        </div>
        <button
          type="button"
          onClick={() => onSelectDate(todayIso)}
          className="rounded-xl border border-line px-3 py-2 text-xs font-semibold text-muted hover:text-fg"
        >
          Mes actual
        </button>
      </div>

      {loading ? (
        <div className="rounded-2xl border border-line bg-surface p-8 text-center text-sm text-muted">
          Cargando mes…
        </div>
      ) : (
        <div className="overflow-hidden rounded-2xl border border-line bg-surface">
          <div className="grid grid-cols-7 border-b border-line bg-bg/60">
            {WEEKDAYS.map((w, i) => (
              <div
                key={WEEKDAYS_SM[i]}
                className="px-0.5 py-2 text-center text-[10px] font-bold uppercase tracking-wide text-muted"
              >
                <span className="sm:hidden">{w}</span>
                <span className="hidden sm:inline">{WEEKDAYS_SM[i]}</span>
              </div>
            ))}
          </div>

          <div className="grid grid-cols-7">
            {grid.days.map((d) => {
              const list = byDate.get(d.iso) ?? [];
              const isToday = d.iso === todayIso;
              const isSelected = d.iso === selectedDate;
              return (
                <div
                  key={d.iso}
                  className={`min-h-[72px] border-b border-r border-line p-1 last:border-r-0 sm:min-h-[100px] sm:p-1.5 ${
                    !d.inMonth ? "bg-bg/40" : "bg-surface"
                  } ${isSelected ? "ring-1 ring-inset ring-accent/50" : ""}`}
                >
                  <div className="flex items-center justify-between gap-0.5">
                    <button
                      type="button"
                      onClick={() => onOpenWeek?.(d.iso)}
                      className={`flex h-9 w-9 items-center justify-center rounded-full text-xs font-bold sm:h-7 sm:w-7 ${
                        isToday
                          ? "bg-accent text-accent-fg"
                          : d.inMonth
                            ? "text-fg hover:bg-surface-2"
                            : "text-muted"
                      }`}
                      title="Ver semana"
                    >
                      {d.day}
                    </button>
                    <button
                      type="button"
                      onClick={() => onAddDay?.(d.iso)}
                      className="inline-flex h-9 w-9 items-center justify-center rounded-lg text-muted opacity-80 hover:bg-accent-soft hover:text-accent-text hover:opacity-100 sm:h-7 sm:w-7"
                      title="Agendar en este día"
                      aria-label={`Agendar el ${d.iso}`}
                    >
                      <Plus className="h-4 w-4 sm:h-3.5 sm:w-3.5" />
                    </button>
                  </div>

                  {/* Móvil: solo cantidad */}
                  {list.length > 0 && (
                    <button
                      type="button"
                      onClick={() => onOpenWeek?.(d.iso)}
                      className="mt-1 w-full rounded-md bg-accent-soft px-1 py-0.5 text-[10px] font-bold text-accent-text sm:hidden"
                    >
                      {list.length} turno{list.length === 1 ? "" : "s"}
                    </button>
                  )}

                  <ul className="mt-1 hidden space-y-0.5 sm:block">
                    {list.slice(0, 3).map((app) => (
                      <li key={app.id}>
                        <button
                          type="button"
                          onClick={() => onOpenWeek?.(d.iso)}
                          className="w-full truncate rounded px-1 py-0.5 text-left text-[10px] font-medium text-fg hover:bg-accent-soft"
                          title={`${String(app.start_time).slice(0, 5)} ${app.client_name}`}
                        >
                          <span className="tabular-nums text-muted">
                            {String(app.start_time).slice(0, 5)}
                          </span>{" "}
                          {app.client_name}
                        </button>
                      </li>
                    ))}
                    {list.length > 3 && (
                      <li className="px-1 text-[10px] font-semibold text-muted">
                        +{list.length - 3} más
                      </li>
                    )}
                  </ul>
                </div>
              );
            })}
          </div>

          <p className="border-t border-line px-3 py-2 text-[11px] text-muted">
            Tocá el día para abrir la semana. El + agenda un turno ese día.
          </p>
        </div>
      )}
    </section>
  );
}
