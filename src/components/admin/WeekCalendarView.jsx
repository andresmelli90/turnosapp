import { useMemo, useRef } from "react";
import { ChevronLeft, ChevronRight, Plus } from "lucide-react";
import {
  formatDisplayDate,
  getWeekDays,
  minutesToTime,
  shiftISODate,
  startOfWeekMonday,
  timeToMinutes,
} from "../../lib/dates";
import {
  eventBlockHeight,
  layoutTimedEvents,
  overlapStyle,
} from "../../utils/calendarLayout";
import {
  appointmentEventTitle,
  CalendarEventContent,
} from "./CalendarEventContent";

const ROW_H = 36;
const SLOT_MIN = 30;
const TIME_W = 52; // px — ancho del eje horario
const DAY_MIN_W = 64; // px mínimo por día (móvil: scroll horizontal)

const STATION_COLORS = [
  "bg-accent-soft border-accent/40 text-fg",
  "bg-ok-soft border-ok/30 text-fg",
  "bg-warn-soft border-warn/30 text-fg",
  "bg-bad-soft border-bad/25 text-fg",
  "bg-surface-2 border-line text-fg",
];

function scheduleBounds(schedules) {
  if (!schedules?.length) return { startMin: 8 * 60, endMin: 20 * 60 };
  let startMin = Infinity;
  let endMin = -Infinity;
  for (const s of schedules) {
    startMin = Math.min(startMin, timeToMinutes(s.start_time));
    endMin = Math.max(endMin, timeToMinutes(s.end_time));
  }
  if (!Number.isFinite(startMin) || !Number.isFinite(endMin)) {
    return { startMin: 8 * 60, endMin: 20 * 60 };
  }
  startMin = Math.floor(startMin / SLOT_MIN) * SLOT_MIN;
  endMin = Math.ceil(endMin / SLOT_MIN) * SLOT_MIN;
  if (endMin <= startMin) endMin = startMin + 60;
  return { startMin, endMin };
}

function hourLabel(minutes) {
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  if (m !== 0) return "";
  return `${String(h).padStart(2, "0")}:00`;
}

export function WeekCalendarView({
  selectedDate,
  todayIso,
  appointments,
  stations,
  schedules,
  loading,
  calendarPrefs = null,
  onSelectDate,
  onShiftWeek,
  onSlotClick,
  onAppointmentClick,
}) {
  const useStationColors = calendarPrefs?.useStationColors !== false;
  const weekDays = useMemo(() => getWeekDays(selectedDate), [selectedDate]);
  const { startMin, endMin } = useMemo(() => scheduleBounds(schedules), [schedules]);
  const slots = useMemo(() => {
    const list = [];
    for (let m = startMin; m < endMin; m += SLOT_MIN) list.push(m);
    return list;
  }, [startMin, endMin]);

  const stationColor = useMemo(() => {
    const map = new Map();
    stations.forEach((s, i) => map.set(s.id, STATION_COLORS[i % STATION_COLORS.length]));
    return map;
  }, [stations]);

  const byDate = useMemo(() => {
    const map = new Map(weekDays.map((d) => [d.iso, []]));
    for (const a of appointments) {
      if (!map.has(a.date)) continue;
      map.get(a.date).push(a);
    }
    return map;
  }, [appointments, weekDays]);

  const scrollRef = useRef(null);
  const weekLabel = `${formatDisplayDate(weekDays[0].iso)} – ${formatDisplayDate(weekDays[6].iso)}`;
  const totalH = slots.length * ROW_H;
  const gridCols = `${TIME_W}px repeat(7, minmax(${DAY_MIN_W}px, 1fr))`;
  const minGridW = TIME_W + 7 * DAY_MIN_W;

  return (
    <section className="space-y-3">
      <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap sm:items-center sm:justify-between">
        <div className="flex min-w-0 items-center gap-1.5">
          <button
            type="button"
            onClick={() => onShiftWeek(-1)}
            aria-label="Semana anterior"
            className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-line bg-surface text-muted hover:text-fg"
          >
            <ChevronLeft className="h-4 w-4" />
          </button>
          <button
            type="button"
            onClick={() => onShiftWeek(1)}
            aria-label="Semana siguiente"
            className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-line bg-surface text-muted hover:text-fg"
          >
            <ChevronRight className="h-4 w-4" />
          </button>
          <p className="ml-1 min-w-0 truncate text-xs font-bold tabular-nums text-fg sm:text-sm">
            {weekLabel}
          </p>
        </div>
        <button
          type="button"
          onClick={() => onSelectDate(todayIso)}
          className="self-start rounded-xl border border-line px-3 py-2 text-xs font-semibold text-muted hover:text-fg sm:self-auto"
        >
          Ir a esta semana
        </button>
      </div>

      {loading ? (
        <div className="rounded-2xl border border-line bg-surface p-8 text-center text-sm text-muted">
          Cargando semana…
        </div>
      ) : (
        <div className="overflow-hidden rounded-2xl border border-line bg-surface">
          <div ref={scrollRef} className="max-h-[min(68vh,680px)] overflow-auto overscroll-contain">
            <div style={{ minWidth: minGridW }}>
              {/* Cabecera días — sticky top */}
              <div
                className="sticky top-0 z-20 grid border-b border-line bg-bg/95 backdrop-blur-sm"
                style={{ gridTemplateColumns: gridCols }}
              >
                <div
                  className="sticky left-0 z-30 border-r border-line bg-bg/95"
                  style={{ width: TIME_W }}
                />
                {weekDays.map((d) => {
                  const isToday = d.iso === todayIso;
                  const isSelected = d.iso === selectedDate;
                  return (
                    <button
                      key={d.iso}
                      type="button"
                      onClick={() => onSelectDate(d.iso)}
                      className={`border-r border-line px-0.5 py-2 text-center last:border-r-0 ${
                        isSelected ? "bg-accent-soft/60" : ""
                      }`}
                    >
                      <p className="text-[10px] font-semibold uppercase tracking-wide text-muted">
                        {d.weekday}
                      </p>
                      <p
                        className={`mx-auto mt-0.5 flex h-7 w-7 items-center justify-center rounded-full text-sm font-bold ${
                          isToday ? "bg-accent text-accent-fg" : "text-fg"
                        }`}
                      >
                        {d.day}
                      </p>
                    </button>
                  );
                })}
              </div>

              <div className="grid" style={{ gridTemplateColumns: gridCols }}>
                {/* Eje horario sticky */}
                <div
                  className="sticky left-0 z-20 border-r border-line bg-surface"
                  style={{ height: totalH, width: TIME_W }}
                >
                  {slots.map((m) => {
                    const label = hourLabel(m);
                    if (!label) return null;
                    const top = ((m - startMin) / SLOT_MIN) * ROW_H;
                    // Evitar que la primera hora quede cortada arriba
                    const safeTop = Math.max(2, top - 7);
                    return (
                      <div
                        key={m}
                        className="absolute left-0 right-0 px-1 text-center text-[10px] font-semibold tabular-nums leading-none text-muted"
                        style={{ top: safeTop }}
                      >
                        {label}
                      </div>
                    );
                  })}
                </div>

                {weekDays.map((d) => {
                  const dayApps = byDate.get(d.iso) ?? [];
                  const layout = layoutTimedEvents(dayApps);
                  return (
                    <div
                      key={d.iso}
                      role="presentation"
                      className="relative cursor-pointer border-r border-line last:border-r-0 hover:bg-accent-soft/10"
                      style={{ height: totalH }}
                      onClick={(e) => {
                        if (e.target.closest("[data-appt]")) return;
                        const rect = e.currentTarget.getBoundingClientRect();
                        const offsetY = e.clientY - rect.top;
                        const minutes =
                          startMin + Math.floor(offsetY / ROW_H) * SLOT_MIN;
                        const clamped = Math.max(
                          startMin,
                          Math.min(endMin - SLOT_MIN, minutes)
                        );
                        onSlotClick?.({ date: d.iso, time: minutesToTime(clamped) });
                      }}
                    >
                      {slots.map((m) => (
                        <div
                          key={m}
                          className={`absolute inset-x-0 border-t ${
                            m % 60 === 0 ? "border-line" : "border-line/35"
                          }`}
                          style={{ top: ((m - startMin) / SLOT_MIN) * ROW_H }}
                        />
                      ))}

                      {dayApps.map((app) => {
                        const pack = layout.get(app.id);
                        const top =
                          ((timeToMinutes(app.start_time) - startMin) / SLOT_MIN) * ROW_H;
                        const height = eventBlockHeight(app, startMin, ROW_H, SLOT_MIN);
                        const blockH = Math.min(height, totalH - top - 2);
                        const color =
                          stationColor.get(app.station_id) || STATION_COLORS[0];
                        const stationName =
                          stations.find((s) => s.id === app.station_id)?.name ?? "";
                        const side = overlapStyle(pack, 1);
                        return (
                          <button
                            key={app.id}
                            type="button"
                            data-appt
                            onClick={(e) => {
                              e.stopPropagation();
                              onAppointmentClick?.(app);
                            }}
                            className={`absolute z-[1] overflow-hidden rounded-md border px-1 py-0.5 text-left shadow-sm transition hover:brightness-95 ${
                              useStationColors ? color : ""
                            }`}
                            style={{
                              top: Math.max(0, top + 1),
                              height: blockH,
                              ...side,
                              ...(useStationColors
                                ? {}
                                : {
                                    background:
                                      calendarPrefs?.eventBgColor || "#fef3c7",
                                    color:
                                      calendarPrefs?.eventTextColor || "#18181b",
                                    borderColor:
                                      calendarPrefs?.eventBorderColor || "#fbbf24",
                                  }),
                            }}
                            title={`${appointmentEventTitle(app, calendarPrefs)}${
                              stationName ? ` · ${stationName}` : ""
                            }`}
                          >
                            <CalendarEventContent
                              appointment={app}
                              prefs={calendarPrefs}
                              height={blockH}
                              mutedSecondary={useStationColors}
                            />
                          </button>
                        );
                      })}
                    </div>
                  );
                })}
              </div>
            </div>
          </div>

          <p className="flex items-start gap-1.5 border-t border-line px-3 py-2 text-[11px] leading-snug text-muted">
            <Plus className="mt-0.5 h-3 w-3 shrink-0" aria-hidden />
            <span>
              Deslizá horizontal en el celular. Tocá un hueco para agendar o un turno para
              gestionarlo.
            </span>
          </p>
        </div>
      )}
    </section>
  );
}

export function shiftWeekFromDate(selectedDate, deltaWeeks) {
  const start = startOfWeekMonday(selectedDate);
  return shiftISODate(start, deltaWeeks * 7);
}
