import { useMemo, useState } from "react";
import { Check, Edit3, Plus, X, Users } from "lucide-react";
import { minutesToTime, parseISODate, timeToMinutes } from "../../lib/dates";
import {
  eventBlockHeight,
  layoutTimedEvents,
  overlapStyle,
} from "../../utils/calendarLayout";
import {
  getClosedRangesWithin,
  getEffectiveOpenIntervals,
  isMinuteWithinOpenIntervals,
} from "../../utils/availability";
import { calendarThemeStyle } from "../../lib/calendarPrefs";
import {
  appointmentEventTitle,
  CalendarEventContent,
} from "./CalendarEventContent";

const ROW_H = 36;
const SLOT_MIN = 30;
const TIME_W = 44;

function scheduleBoundsForStation(openIntervals) {
  if (!openIntervals?.length) return { startMin: 8 * 60, endMin: 20 * 60 };
  let startMin = Infinity;
  let endMin = -Infinity;
  for (const interval of openIntervals) {
    startMin = Math.min(startMin, interval.start);
    endMin = Math.max(endMin, interval.end);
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

/**
 * Columna de puesto con agenda del día tipo calendario (eje horario + bloques).
 */
export function StationColumn({
  station,
  appointments,
  selectedDate,
  schedules = [],
  scheduleBlocks = [],
  nowMinutes = null,
  isToday = false,
  calendarPrefs = null,
  emptyLabel = "Sin turnos para este día",
  onAdd,
  onRename,
  onAppointmentClick,
}) {
  const showNowLine = calendarPrefs?.showNowLine !== false;
  const nowLineColor = calendarPrefs?.nowLineColor || "#ef4444";
  const showClosedRanges = calendarPrefs?.showClosedRanges !== false;
  const useStationColors = calendarPrefs?.useStationColors !== false;
  const themeStyle = calendarThemeStyle(calendarPrefs);
  const [editing, setEditing] = useState(false);
  const [name, setName] = useState(station.name);
  const [saving, setSaving] = useState(false);

  const dayOfWeek = useMemo(() => {
    const dt = parseISODate(selectedDate);
    return dt ? dt.getDay() : null;
  }, [selectedDate]);

  const openIntervals = useMemo(() => {
    if (dayOfWeek == null) return [];
    return getEffectiveOpenIntervals(
      schedules,
      scheduleBlocks,
      station.id,
      dayOfWeek,
      selectedDate
    );
  }, [schedules, scheduleBlocks, station.id, dayOfWeek, selectedDate]);

  const { startMin, endMin } = useMemo(
    () => scheduleBoundsForStation(openIntervals),
    [openIntervals]
  );

  const slots = useMemo(() => {
    const list = [];
    for (let m = startMin; m < endMin; m += SLOT_MIN) list.push(m);
    return list;
  }, [startMin, endMin]);

  const closedRanges = useMemo(
    () => getClosedRangesWithin(openIntervals, startMin, endMin),
    [openIntervals, startMin, endMin]
  );

  const layout = useMemo(() => layoutTimedEvents(appointments), [appointments]);
  const totalH = Math.max(slots.length * ROW_H, ROW_H * 4);

  const nowTop =
    showNowLine &&
    isToday &&
    nowMinutes != null &&
    nowMinutes >= startMin &&
    nowMinutes <= endMin
      ? ((nowMinutes - startMin) / SLOT_MIN) * ROW_H
      : null;

  async function save() {
    const nextName = name.trim();
    if (!nextName) return;
    setSaving(true);
    const ok = await onRename?.(station.id, nextName);
    setSaving(false);
    if (ok) setEditing(false);
  }

  const iconBtn =
    "inline-flex h-10 w-10 items-center justify-center rounded-lg border border-line/80 bg-bg/70 text-muted transition hover:border-accent/50 hover:bg-surface hover:text-accent-text focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/50 sm:h-8 sm:w-8";

  return (
    <section
      className="flex min-w-0 flex-col overflow-hidden rounded-2xl border shadow-sm shadow-black/[0.025]"
      style={{
        ...themeStyle,
        background: "var(--cal-bg)",
        borderColor: "var(--cal-line)",
        color: "var(--cal-text)",
      }}
    >
      <header
        className="flex min-h-[64px] items-center justify-between gap-2 border-b px-3 py-2.5 sm:px-3.5"
        style={{
          borderColor: "var(--cal-line)",
          background: "var(--cal-header-bg)",
          color: "var(--cal-header-text)",
        }}
      >
        {editing ? (
          <div className="flex w-full items-center gap-1.5">
            <input
              autoFocus
              value={name}
              disabled={saving}
              aria-label="Nombre del puesto"
              onChange={(e) => setName(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  e.preventDefault();
                  save();
                }
                if (e.key === "Escape") {
                  setName(station.name);
                  setEditing(false);
                }
              }}
              className="min-w-0 flex-1 rounded-lg border border-line bg-bg px-2.5 py-2 text-sm font-semibold text-fg outline-none transition focus:border-accent focus:ring-2 focus:ring-accent/15"
            />
            <button
              type="button"
              disabled={saving || !name.trim()}
              onClick={save}
              aria-label="Guardar nombre"
              className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-ok text-white disabled:opacity-50"
            >
              <Check className="h-4 w-4" />
            </button>
            <button
              type="button"
              disabled={saving}
              onClick={() => {
                setName(station.name);
                setEditing(false);
              }}
              aria-label="Cancelar edición"
              className={iconBtn}
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        ) : (
          <>
            <div className="flex min-w-0 items-center gap-2">
              <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-accent/10 text-accent-text">
                <Users className="h-3.5 w-3.5" aria-hidden />
              </div>
              <div className="min-w-0">
                <h3
                  className="truncate text-sm font-extrabold"
                  style={{ color: "var(--cal-header-text)" }}
                >
                  {station.name}
                </h3>
                <p
                  className="text-[10px] font-medium"
                  style={{
                    color:
                      "color-mix(in srgb, var(--cal-header-text) 65%, transparent)",
                  }}
                >
                  {appointments.length}{" "}
                  {appointments.length === 1 ? "turno" : "turnos"}
                </p>
              </div>
            </div>
            <div className="flex shrink-0 items-center gap-1">
              <button
                type="button"
                onClick={() => onAdd?.(station.id)}
                aria-label={`Agendar en ${station.name}`}
                title="Agendar turno"
                className="inline-flex h-9 items-center gap-1 rounded-lg bg-accent px-2.5 text-xs font-bold text-accent-fg shadow-sm shadow-accent/15 transition hover:-translate-y-0.5 sm:h-8"
              >
                <Plus className="h-3.5 w-3.5" aria-hidden />
                <span className="hidden sm:inline">Agregar</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setName(station.name);
                  setEditing(true);
                }}
                aria-label={`Renombrar ${station.name}`}
                title="Renombrar puesto"
                className={iconBtn}
              >
                <Edit3 className="h-3.5 w-3.5" />
              </button>
            </div>
          </>
        )}
      </header>

      <div
        className="relative max-h-[min(62vh,560px)] overflow-auto overscroll-contain"
        style={{ background: "var(--cal-grid-bg)" }}
      >
        {openIntervals.length === 0 ? (
          <div className="flex min-h-40 flex-col items-center justify-center px-4 py-8 text-center">
            <p className="text-xs font-semibold" style={{ color: "var(--cal-text)" }}>
              Sin horario este día
            </p>
            <p className="mt-1 text-[11px]" style={{ color: "var(--cal-muted)" }}>
              Este puesto no tiene franjas abiertas para la fecha elegida.
            </p>
          </div>
        ) : (
          <div className="relative flex" style={{ height: totalH, minWidth: 220 }}>
            <div
              className="sticky left-0 z-[2] shrink-0 border-r"
              style={{
                width: TIME_W,
                borderColor: "var(--cal-line)",
                background: "color-mix(in srgb, var(--cal-bg) 95%, transparent)",
              }}
            >
              {slots.map((m) => {
                const label = hourLabel(m);
                if (!label) return null;
                const top = ((m - startMin) / SLOT_MIN) * ROW_H;
                return (
                  <div
                    key={m}
                    className="absolute left-0 right-0 px-0.5 text-center text-[9px] font-semibold tabular-nums leading-none"
                    style={{ top: Math.max(2, top - 5), color: "var(--cal-muted)" }}
                  >
                    {label}
                  </div>
                );
              })}
            </div>

            <div
              role="presentation"
              className="relative min-w-0 flex-1 cursor-pointer"
              onClick={(e) => {
                if (e.target.closest("[data-appt]")) return;
                if (e.target.closest("[data-closed]")) return;
                const rect = e.currentTarget.getBoundingClientRect();
                const offsetY = e.clientY - rect.top;
                const minutes = startMin + Math.floor(offsetY / ROW_H) * SLOT_MIN;
                const clamped = Math.max(startMin, Math.min(endMin - SLOT_MIN, minutes));
                if (!isMinuteWithinOpenIntervals(openIntervals, clamped)) return;
                onAdd?.(station.id, minutesToTime(clamped));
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
                  return (
                    <div
                      key={`${range.start}-${range.end}`}
                      data-closed
                      title="Puesto cerrado"
                      className="pointer-events-none absolute inset-x-0 z-[1]"
                      style={{
                        top,
                        height,
                        background:
                          "color-mix(in srgb, var(--cal-muted) 12%, var(--cal-grid-bg))",
                        backgroundImage:
                          "repeating-linear-gradient(-45deg, transparent, transparent 5px, color-mix(in srgb, var(--cal-text) 6%, transparent) 5px, color-mix(in srgb, var(--cal-text) 6%, transparent) 10px)",
                      }}
                    />
                  );
                })}

              {nowTop != null && (
                <div
                  className="pointer-events-none absolute inset-x-0 z-[3]"
                  style={{
                    top: nowTop,
                    borderTop: `2px solid ${nowLineColor}`,
                  }}
                >
                  <span
                    className="absolute -left-0.5 -top-1.5 h-3 w-3 rounded-full"
                    style={{ background: nowLineColor }}
                  />
                </div>
              )}

              {appointments.length === 0 && (
                <div className="pointer-events-none absolute inset-0 z-[1] flex items-center justify-center px-3">
                  <p
                    className="rounded-lg px-2.5 py-1.5 text-center text-[11px] font-semibold shadow-sm"
                    style={{
                      background: "color-mix(in srgb, var(--cal-bg) 90%, transparent)",
                      color: "var(--cal-muted)",
                    }}
                  >
                    {emptyLabel}
                    <span className="mt-0.5 block font-medium opacity-80">
                      Tocá un hueco para agendar
                    </span>
                  </p>
                </div>
              )}

              {appointments.map((app) => {
                const pack = layout.get(app.id);
                const top =
                  ((timeToMinutes(app.start_time) - startMin) / SLOT_MIN) * ROW_H;
                const height = eventBlockHeight(app, startMin, ROW_H, SLOT_MIN);
                const blockH = Math.min(height, totalH - top - 2);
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
                    className={`absolute z-[2] overflow-hidden rounded-lg border px-1.5 py-1 text-left shadow-sm transition hover:brightness-95 ${
                      useStationColors
                        ? "border-accent/35 bg-accent-soft text-fg"
                        : ""
                    }`}
                    style={{
                      top: Math.max(0, top + 1),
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
          </div>
        )}
      </div>
    </section>
  );
}
