import { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Check, ChevronLeft, ChevronRight, Edit3, Plus, X } from "lucide-react";
import {
  formatLongDate,
  minutesToTime,
  parseISODate,
  shiftISODate,
  timeToMinutes,
} from "../../lib/dates";
import {
  eventBlockHeight,
  layoutTimedEvents,
  overlapStyle,
} from "../../utils/calendarLayout";
import {
  blockIntervalsForDate,
  getClosedRangesWithin,
  getEffectiveOpenIntervals,
  isMinuteWithinOpenIntervals,
} from "../../utils/availability";
import { calendarThemeStyle } from "../../lib/calendarPrefs";
import {
  appointmentEventTitle,
  CalendarEventContent,
} from "./CalendarEventContent";

const ROW_H = 40;
const SLOT_MIN = 30;
const TIME_W = 48;
const STATION_MIN_W = 120;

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
  if (minutes % 60 !== 0) return "";
  const h = Math.floor(minutes / 60);
  return `${String(h).padStart(2, "0")}:00`;
}

function isMobileViewport() {
  if (typeof window === "undefined") return false;
  return window.matchMedia("(max-width: 767px)").matches;
}

function StationHeaderCell({ station, onRename }) {
  const [editing, setEditing] = useState(false);
  const [mobileModal, setMobileModal] = useState(false);
  const [name, setName] = useState(station.name);
  const [saving, setSaving] = useState(false);
  const inputRef = useRef(null);

  useEffect(() => {
    if (!editing && !mobileModal) setName(station.name);
  }, [station.name, editing, mobileModal]);

  useEffect(() => {
    if (!mobileModal) return;
    const t = requestAnimationFrame(() => inputRef.current?.focus());
    const onKey = (e) => {
      if (e.key === "Escape" && !saving) closeMobile();
    };
    document.addEventListener("keydown", onKey);
    return () => {
      cancelAnimationFrame(t);
      document.removeEventListener("keydown", onKey);
    };
  }, [mobileModal, saving]);

  function closeMobile() {
    setName(station.name);
    setMobileModal(false);
  }

  function closeInline() {
    setName(station.name);
    setEditing(false);
  }

  function startEdit(e) {
    e.stopPropagation();
    setName(station.name);
    if (isMobileViewport()) setMobileModal(true);
    else setEditing(true);
  }

  async function save() {
    const nextName = name.trim();
    if (!nextName || !onRename) return;
    if (nextName === station.name) {
      setEditing(false);
      setMobileModal(false);
      return;
    }
    setSaving(true);
    const ok = await onRename(station.id, nextName);
    setSaving(false);
    if (ok) {
      setEditing(false);
      setMobileModal(false);
    }
  }

  if (!onRename) {
    return (
      <div
        className="truncate border-r px-2 py-2.5 text-center text-xs font-bold last:border-r-0"
        style={{ borderColor: "var(--cal-line)", color: "var(--cal-header-text)" }}
        title={station.name}
      >
        {station.name}
      </div>
    );
  }

  return (
    <>
      {editing ? (
        <div
          className="flex items-center gap-1 border-r px-1.5 py-1.5 last:border-r-0"
          style={{ borderColor: "var(--cal-line)", color: "var(--cal-header-text)" }}
        >
          <input
            autoFocus
            value={name}
            disabled={saving}
            aria-label={`Nombre de ${station.name}`}
            onChange={(e) => setName(e.target.value)}
            onClick={(e) => e.stopPropagation()}
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                e.preventDefault();
                save();
              }
              if (e.key === "Escape") closeInline();
            }}
            className="min-w-0 flex-1 rounded-lg border border-line bg-bg px-2 py-1.5 text-xs font-semibold text-fg outline-none focus:border-accent focus:ring-2 focus:ring-accent/15"
          />
          <button
            type="button"
            disabled={saving || !name.trim()}
            onClick={(e) => {
              e.stopPropagation();
              save();
            }}
            aria-label="Guardar nombre"
            title="Guardar"
            className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-ok text-white disabled:opacity-50"
          >
            <Check className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            disabled={saving}
            onClick={(e) => {
              e.stopPropagation();
              closeInline();
            }}
            aria-label="Cancelar edición"
            title="Cancelar"
            className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-line bg-bg text-muted hover:text-fg"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      ) : (
        <div
          className="group flex items-center justify-center gap-1 border-r px-1.5 py-2 last:border-r-0"
          style={{ borderColor: "var(--cal-line)", color: "var(--cal-header-text)" }}
        >
          <p
            className="min-w-0 truncate text-center text-xs font-bold"
            style={{ color: "var(--cal-header-text)" }}
            title={station.name}
          >
            {station.name}
          </p>
          <button
            type="button"
            onClick={startEdit}
            aria-label={`Renombrar ${station.name}`}
            title="Renombrar puesto"
            className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-transparent text-muted opacity-100 transition hover:border-line hover:bg-bg hover:text-accent-text sm:h-7 sm:w-7 sm:opacity-0 sm:group-hover:opacity-100"
          >
            <Edit3 className="h-3.5 w-3.5" />
          </button>
        </div>
      )}

      {mobileModal &&
        createPortal(
          <div
            className="fixed inset-0 z-[95] flex items-end justify-center bg-black/60 md:hidden"
            onMouseDown={(e) => {
              if (e.target === e.currentTarget && !saving) closeMobile();
            }}
          >
            <div
              role="dialog"
              aria-modal="true"
              aria-labelledby={`rename-station-${station.id}`}
              className="pop-in w-full max-w-md rounded-t-3xl border border-line bg-surface p-5 shadow-2xl pb-[max(1.25rem,env(safe-area-inset-bottom))]"
              onMouseDown={(e) => e.stopPropagation()}
            >
              <div className="mb-4 flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <p className="text-[11px] font-bold uppercase tracking-wider text-muted">
                    Renombrar puesto
                  </p>
                  <h2
                    id={`rename-station-${station.id}`}
                    className="mt-0.5 truncate text-base font-extrabold text-fg"
                  >
                    {station.name}
                  </h2>
                </div>
                <button
                  type="button"
                  disabled={saving}
                  onClick={closeMobile}
                  aria-label="Cerrar"
                  className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-line text-muted hover:text-fg"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>

              <label
                htmlFor={`rename-input-${station.id}`}
                className="mb-1.5 block text-xs font-semibold text-fg"
              >
                Nuevo nombre
              </label>
              <input
                ref={inputRef}
                id={`rename-input-${station.id}`}
                type="text"
                value={name}
                disabled={saving}
                onChange={(e) => setName(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") {
                    e.preventDefault();
                    save();
                  }
                }}
                className="w-full rounded-xl border border-line bg-bg px-3.5 py-3 text-base font-semibold text-fg outline-none focus:border-accent focus:ring-2 focus:ring-accent/15 disabled:opacity-60"
              />

              <div className="mt-4 flex flex-col gap-2">
                <button
                  type="button"
                  disabled={saving || !name.trim()}
                  onClick={save}
                  className="inline-flex min-h-11 w-full items-center justify-center rounded-xl bg-accent px-4 py-2.5 text-sm font-bold text-accent-fg disabled:opacity-50"
                >
                  {saving ? "Guardando…" : "Guardar"}
                </button>
                <button
                  type="button"
                  disabled={saving}
                  onClick={closeMobile}
                  className="inline-flex min-h-11 w-full items-center justify-center rounded-xl border border-line px-4 py-2.5 text-sm font-medium text-fg disabled:opacity-50"
                >
                  Cancelar
                </button>
              </div>
            </div>
          </div>,
          document.body
        )}
    </>
  );
}

export function DayCalendarView({
  selectedDate,
  todayIso,
  appointments,
  stations,
  schedules,
  scheduleBlocks = [],
  loading,
  nowMinutes = null,
  calendarPrefs = null,
  onShiftDay,
  onSlotClick,
  onAppointmentClick,
  onGoToday,
  onRename,
}) {
  const showNowLine = calendarPrefs?.showNowLine !== false;
  const nowLineColor = calendarPrefs?.nowLineColor || "#ef4444";
  const showClosedRanges = calendarPrefs?.showClosedRanges !== false;
  const useStationColors = calendarPrefs?.useStationColors !== false;
  const themeStyle = calendarThemeStyle(calendarPrefs);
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

  const byStation = useMemo(() => {
    const map = new Map(stations.map((s) => [s.id, []]));
    for (const a of appointments) {
      if (a.date !== selectedDate) continue;
      if (!map.has(a.station_id)) continue;
      map.get(a.station_id).push(a);
    }
    return map;
  }, [appointments, stations, selectedDate]);

  const dayOfWeek = useMemo(() => {
    const dt = parseISODate(selectedDate);
    return dt ? dt.getDay() : null;
  }, [selectedDate]);

  const openByStation = useMemo(() => {
    const map = new Map();
    if (dayOfWeek == null) return map;
    for (const s of stations) {
      map.set(
        s.id,
        getEffectiveOpenIntervals(
          schedules,
          scheduleBlocks,
          s.id,
          dayOfWeek,
          selectedDate
        )
      );
    }
    return map;
  }, [stations, schedules, scheduleBlocks, dayOfWeek, selectedDate]);

  const closedByStation = useMemo(() => {
    const map = new Map();
    for (const s of stations) {
      map.set(
        s.id,
        getClosedRangesWithin(openByStation.get(s.id) ?? [], startMin, endMin)
      );
    }
    return map;
  }, [stations, openByStation, startMin, endMin]);

  const blocksByStation = useMemo(() => {
    const map = new Map();
    for (const s of stations) {
      map.set(
        s.id,
        blockIntervalsForDate(scheduleBlocks, selectedDate, s.id, startMin, endMin)
      );
    }
    return map;
  }, [stations, scheduleBlocks, selectedDate, startMin, endMin]);

  const scrollRef = useRef(null);
  const totalH = slots.length * ROW_H;
  const isToday = selectedDate === todayIso;
  const nowTop =
    showNowLine &&
    isToday &&
    nowMinutes != null &&
    nowMinutes >= startMin &&
    nowMinutes <= endMin
      ? ((nowMinutes - startMin) / SLOT_MIN) * ROW_H
      : null;
  const cols = Math.max(stations.length, 1);
  const gridCols = `${TIME_W}px repeat(${cols}, minmax(${STATION_MIN_W}px, 1fr))`;
  const minGridW = TIME_W + cols * STATION_MIN_W;

  return (
    <section className="space-y-3">
      <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap sm:items-center sm:justify-between">
        <div className="flex min-w-0 items-center gap-1.5">
          <button
            type="button"
            onClick={() => onShiftDay(-1)}
            aria-label="Día anterior"
            className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-line bg-surface text-muted hover:text-fg"
          >
            <ChevronLeft className="h-4 w-4" />
          </button>
          <button
            type="button"
            onClick={() => onShiftDay(1)}
            aria-label="Día siguiente"
            className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-line bg-surface text-muted hover:text-fg"
          >
            <ChevronRight className="h-4 w-4" />
          </button>
          <div className="ml-1 min-w-0">
            <p className="truncate text-xs font-bold text-fg sm:text-sm">
              {formatLongDate(selectedDate)}
            </p>
            {isToday && (
              <span className="mt-0.5 inline-block rounded-md bg-accent-soft px-1.5 py-0.5 text-[10px] font-bold text-accent-text">
                Hoy
              </span>
            )}
          </div>
        </div>
        {!isToday && (
          <button
            type="button"
            onClick={onGoToday}
            className="self-start rounded-xl border border-line px-3 py-2 text-xs font-semibold text-muted hover:text-fg sm:self-auto"
          >
            Ir a hoy
          </button>
        )}
      </div>

      {loading ? (
        <div className="rounded-2xl border border-line bg-surface p-8 text-center text-sm text-muted">
          Cargando día…
        </div>
      ) : stations.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-line bg-surface p-8 text-center text-sm text-muted">
          No hay puestos activos para mostrar la agenda del día.
        </div>
      ) : (
        <div
          className="overflow-hidden rounded-2xl border"
          style={{
            ...themeStyle,
            background: "var(--cal-bg)",
            borderColor: "var(--cal-line)",
            color: "var(--cal-text)",
          }}
        >
          <div ref={scrollRef} className="max-h-[min(68vh,680px)] overflow-auto overscroll-contain">
            <div style={{ minWidth: minGridW }}>
              <div
                className="sticky top-0 z-20 grid border-b backdrop-blur-sm"
                style={{
                  gridTemplateColumns: gridCols,
                  background: "color-mix(in srgb, var(--cal-header-bg) 95%, transparent)",
                  borderColor: "var(--cal-line)",
                  color: "var(--cal-header-text)",
                }}
              >
                <div
                  className="sticky left-0 z-30 border-r"
                  style={{
                    width: TIME_W,
                    background: "color-mix(in srgb, var(--cal-header-bg) 95%, transparent)",
                    borderColor: "var(--cal-line)",
                  }}
                />
                {stations.map((s) => (
                  <StationHeaderCell key={s.id} station={s} onRename={onRename} />
                ))}
              </div>

              <div className="grid" style={{ gridTemplateColumns: gridCols }}>
                <div
                  className="sticky left-0 z-20 border-r"
                  style={{
                    height: totalH,
                    width: TIME_W,
                    background: "var(--cal-bg)",
                    borderColor: "var(--cal-line)",
                  }}
                >
                  {slots.map((m) => {
                    const label = hourLabel(m);
                    if (!label) return null;
                    const top = ((m - startMin) / SLOT_MIN) * ROW_H;
                    const safeTop = Math.max(2, top - 7);
                    return (
                      <div
                        key={m}
                        className="absolute left-0 right-0 px-1 text-center text-[10px] font-semibold tabular-nums leading-none"
                        style={{ top: safeTop, color: "var(--cal-muted)" }}
                      >
                        {label}
                      </div>
                    );
                  })}
                  {nowTop != null && (
                    <div
                      className="pointer-events-none absolute right-0 z-[3] h-0 w-full"
                      style={{ top: nowTop }}
                      aria-hidden
                    >
                      <span
                        className="absolute -right-1.5 -top-1.5 h-3 w-3 rounded-full"
                        style={{ background: nowLineColor }}
                      />
                    </div>
                  )}
                </div>

                {stations.map((station) => {
                  const dayApps = byStation.get(station.id) ?? [];
                  const layout = layoutTimedEvents(dayApps);
                  const openIntervals = openByStation.get(station.id) ?? [];
                  const closedRanges = closedByStation.get(station.id) ?? [];
                  const stationBlocks = blocksByStation.get(station.id) ?? [];
                  return (
                    <div
                      key={station.id}
                      role="presentation"
                      className="relative cursor-pointer border-r last:border-r-0"
                      style={{
                        height: totalH,
                        background: "var(--cal-grid-bg)",
                        borderColor: "var(--cal-line)",
                      }}
                      onClick={(e) => {
                        if (e.target.closest("[data-appt]")) return;
                        if (e.target.closest("[data-closed]")) return;
                        const rect = e.currentTarget.getBoundingClientRect();
                        const offsetY = e.clientY - rect.top;
                        const minutes =
                          startMin + Math.floor(offsetY / ROW_H) * SLOT_MIN;
                        const clamped = Math.max(
                          startMin,
                          Math.min(endMin - SLOT_MIN, minutes)
                        );
                        if (!isMinuteWithinOpenIntervals(openIntervals, clamped)) {
                          return;
                        }
                        onSlotClick?.({
                          date: selectedDate,
                          time: minutesToTime(clamped),
                          stationId: station.id,
                        });
                      }}
                    >
                      {slots.map((m) => (
                        <div
                          key={m}
                          className="absolute inset-x-0 border-t"
                          style={{
                            top: ((m - startMin) / SLOT_MIN) * ROW_H,
                            borderColor:
                              m % 60 === 0
                                ? "var(--cal-line)"
                                : "color-mix(in srgb, var(--cal-line) 45%, transparent)",
                          }}
                        />
                      ))}

                      {showClosedRanges &&
                        closedRanges.map((range) => {
                          const top = ((range.start - startMin) / SLOT_MIN) * ROW_H;
                          const height = ((range.end - range.start) / SLOT_MIN) * ROW_H;
                          const blockHit = stationBlocks.find(
                            (b) => range.start < b.end && range.end > b.start
                          );
                          const label = blockHit?.title || "Puesto cerrado";
                          return (
                            <div
                              key={`${range.start}-${range.end}`}
                              data-closed
                              title={label}
                              className="pointer-events-none absolute inset-x-0 z-[1] flex justify-center overflow-hidden"
                              style={{
                                top,
                                height,
                                background:
                                  "color-mix(in srgb, var(--cal-muted) 12%, var(--cal-grid-bg))",
                                backgroundImage:
                                  "repeating-linear-gradient(-45deg, transparent, transparent 5px, color-mix(in srgb, var(--cal-text) 6%, transparent) 5px, color-mix(in srgb, var(--cal-text) 6%, transparent) 10px)",
                              }}
                            >
                              {height >= 24 && (
                                <span
                                  className="sticky top-2 mx-1 mt-2 max-w-full truncate rounded-md px-1.5 py-0.5 text-center text-[10px] font-bold uppercase tracking-wide shadow-sm"
                                  style={{
                                    background:
                                      "color-mix(in srgb, var(--cal-bg) 85%, transparent)",
                                    color: "var(--cal-muted)",
                                  }}
                                >
                                  {label}
                                </span>
                              )}
                            </div>
                          );
                        })}

                      {nowTop != null && (
                        <div
                          className="pointer-events-none absolute inset-x-0 z-[3]"
                          style={{
                            top: nowTop,
                            borderTop: `2px solid ${nowLineColor}`,
                          }}
                          aria-hidden
                        />
                      )}

                      {dayApps.map((app) => {
                        const pack = layout.get(app.id);
                        const top =
                          ((timeToMinutes(app.start_time) - startMin) / SLOT_MIN) * ROW_H;
                        const height = eventBlockHeight(app, startMin, ROW_H, SLOT_MIN);
                        const blockH = Math.min(height, totalH - top - 4);
                        const stationCls =
                          stationColor.get(app.station_id) || STATION_COLORS[0];
                        const side = overlapStyle(pack, 2);
                        return (
                          <button
                            key={app.id}
                            type="button"
                            data-appt
                            onClick={(e) => {
                              e.stopPropagation();
                              onAppointmentClick?.(app);
                            }}
                            className={`absolute z-[1] overflow-hidden rounded-lg border px-1.5 py-1 text-left shadow-sm transition hover:brightness-95 ${
                              useStationColors ? stationCls : ""
                            }`}
                            style={{
                              top: Math.max(0, top + 2),
                              height: blockH,
                              ...side,
                              ...(useStationColors
                                ? {}
                                : {
                                    background: "var(--cal-event-bg)",
                                    color: "var(--cal-event-text)",
                                    borderColor: "var(--cal-event-border)",
                                  }),
                            }}
                            title={appointmentEventTitle(app, calendarPrefs)}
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

          <p
            className="flex items-start gap-1.5 border-t px-3 py-2 text-[11px] leading-snug"
            style={{ borderColor: "var(--cal-line)", color: "var(--cal-muted)" }}
          >
            <Plus className="mt-0.5 h-3 w-3 shrink-0" aria-hidden />
            <span>
              Las franjas grisadas son horario cerrado. En el celular deslizá de costado entre
              puestos. Tocá un hueco abierto para agendar.
            </span>
          </p>
        </div>
      )}
    </section>
  );
}

export function shiftDay(isoDate, delta) {
  return shiftISODate(isoDate, delta);
}
