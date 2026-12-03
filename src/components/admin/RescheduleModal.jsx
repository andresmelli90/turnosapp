import { useEffect, useMemo, useState } from "react";
import { CalendarClock, Clock3, MapPin, X } from "lucide-react";
import {
  DEFAULT_TIMEZONE,
  formatDisplayDate,
  formatLongDate,
  nowInTimezone,
} from "../../lib/dates";
import { getAvailableSlots } from "../../utils/availability";

const field =
  "w-full min-w-0 rounded-xl border border-line bg-bg px-3 py-2.5 text-sm text-fg transition focus:border-accent focus:outline-none focus:ring-2 focus:ring-accent/15 disabled:cursor-not-allowed disabled:opacity-60";
const label = "mb-1.5 block text-xs font-semibold text-fg";

export function RescheduleModal({
  open,
  appointment,
  stations = [],
  schedules = [],
  scheduleBlocks = [],
  appointments = [],
  timeZone = DEFAULT_TIMEZONE,
  onClose,
  onSave,
}) {
  const [stationId, setStationId] = useState("");
  const [date, setDate] = useState("");
  const [time, setTime] = useState("");
  const [error, setError] = useState(null);
  const [saving, setSaving] = useState(false);

  const durationMinutes = Math.max(
    5,
    Number(appointment?.services?.duration_minutes) || 30
  );
  const todayIso = nowInTimezone(timeZone).dateStr;

  useEffect(() => {
    if (!open || !appointment) return;
    setStationId(appointment.station_id || "");
    setDate(appointment.date || todayIso);
    setTime(String(appointment.start_time || "").slice(0, 5));
    setError(null);
    setSaving(false);
  }, [open, appointment, todayIso]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e) => {
      if (e.key === "Escape" && !saving) onClose?.();
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [open, onClose, saving]);

  const slots = useMemo(() => {
    if (!open || !appointment || !date || !stationId) return [];
    return getAvailableSlots({
      dateStr: date,
      durationMinutes,
      stations,
      schedules,
      blocks: scheduleBlocks,
      appointments,
      selectedStationId: stationId,
      excludeAppointmentId: appointment.id,
      stepMinutes: 15,
      timeZone,
    });
  }, [
    open,
    appointment,
    date,
    stationId,
    durationMinutes,
    stations,
    schedules,
    scheduleBlocks,
    appointments,
    timeZone,
  ]);

  useEffect(() => {
    if (!open) return;
    if (time && slots.includes(time)) return;
    setTime(slots[0] || "");
  }, [open, slots, time]);

  if (!open || !appointment) return null;

  const currentStart = String(appointment.start_time || "").slice(0, 5);
  const unchanged =
    stationId === appointment.station_id &&
    date === appointment.date &&
    time === currentStart;

  async function submit(e) {
    e.preventDefault();
    if (!stationId || !date || !time) {
      setError("Elegí puesto, fecha y un horario disponible.");
      return;
    }
    if (unchanged) {
      setError("Elegí un horario distinto al actual.");
      return;
    }
    if (!slots.includes(time)) {
      setError("Ese horario ya no está disponible. Elegí otro.");
      return;
    }

    setSaving(true);
    setError(null);
    try {
      await onSave?.({
        appointmentId: appointment.id,
        station_id: stationId,
        date,
        start_time: `${time}:00`,
      });
    } catch (err) {
      setError(err?.message || "No se pudo reprogramar el turno.");
    } finally {
      setSaving(false);
    }
  }

  const close = () => {
    if (!saving) onClose?.();
  };

  return (
    <div
      className="fixed inset-0 z-[90] flex items-end justify-center bg-black/60 p-0 backdrop-blur-sm sm:items-center sm:p-4"
      onMouseDown={(e) => e.target === e.currentTarget && close()}
    >
      <section
        role="dialog"
        aria-modal="true"
        aria-labelledby="reschedule-title"
        className="pop-in flex max-h-[min(92dvh,100%)] w-full max-w-md flex-col overflow-hidden rounded-t-3xl border border-line bg-surface shadow-2xl sm:rounded-3xl"
      >
        <header className="flex shrink-0 items-start justify-between gap-3 border-b border-line px-5 py-4">
          <div className="flex min-w-0 items-start gap-3">
            <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl bg-accent-soft text-accent-text">
              <CalendarClock className="h-5 w-5" aria-hidden />
            </span>
            <div className="min-w-0">
              <h2
                id="reschedule-title"
                className="text-base font-extrabold tracking-tight text-fg"
              >
                Reprogramar turno
              </h2>
              <p className="mt-0.5 truncate text-xs text-muted">
                {appointment.client_name}
                {appointment.services?.name
                  ? ` · ${appointment.services.name}`
                  : ""}
              </p>
              <p className="mt-2 inline-flex flex-wrap items-center gap-x-2 gap-y-1 rounded-lg bg-bg px-2 py-1 text-[11px] font-medium text-fg">
                <span className="inline-flex items-center gap-1">
                  <Clock3 className="h-3.5 w-3.5 text-muted" aria-hidden />
                  Actual: {formatDisplayDate(appointment.date)} · {currentStart} hs
                </span>
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={close}
            disabled={saving}
            aria-label="Cerrar"
            className="rounded-xl border border-line p-2 text-muted transition hover:bg-surface-2 hover:text-fg disabled:opacity-40"
          >
            <X className="h-4 w-4" />
          </button>
        </header>

        <form
          onSubmit={submit}
          className="min-h-0 flex-1 space-y-5 overflow-y-auto px-5 py-5"
        >
          <div>
            <label htmlFor="rs-station" className={label}>
              Puesto
            </label>
            <div className="relative">
              <MapPin
                className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted"
                aria-hidden
              />
              <select
                id="rs-station"
                value={stationId}
                onChange={(e) => setStationId(e.target.value)}
                disabled={saving || stations.length === 0}
                className={`${field} pl-9`}
              >
                {stations.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div>
            <label htmlFor="rs-date" className={label}>
              Nueva fecha
            </label>
            <input
              id="rs-date"
              type="date"
              min={todayIso}
              value={date}
              onChange={(e) => setDate(e.target.value)}
              disabled={saving}
              className={field}
              required
            />
            {date ? (
              <p className="mt-1.5 text-[11px] text-muted">{formatLongDate(date)}</p>
            ) : null}
          </div>

          <div>
            <p className={label}>Horario disponible</p>
            {slots.length === 0 ? (
              <p className="rounded-xl border border-dashed border-line bg-bg/50 px-3 py-4 text-center text-xs text-muted">
                No hay huecos libres ese día en este puesto.
              </p>
            ) : (
              <div className="grid max-h-48 grid-cols-3 gap-2 overflow-y-auto sm:grid-cols-4">
                {slots.map((slot) => {
                  const active = time === slot;
                  return (
                    <button
                      key={slot}
                      type="button"
                      disabled={saving}
                      onClick={() => setTime(slot)}
                      aria-pressed={active}
                      className={`min-h-10 rounded-xl border text-sm font-bold tabular-nums transition ${
                        active
                          ? "border-accent bg-accent text-accent-fg"
                          : "border-line bg-bg text-fg hover:border-accent/40"
                      }`}
                    >
                      {slot}
                    </button>
                  );
                })}
              </div>
            )}
            <p className="mt-2 text-[11px] text-muted">
              Duración del servicio: {durationMinutes} min
            </p>
          </div>

          {error ? (
            <p
              role="alert"
              className="rounded-xl border border-bad/30 bg-bad-soft px-3 py-2 text-xs font-medium text-bad"
            >
              {error}
            </p>
          ) : null}

          <div className="flex gap-2 pt-1">
            <button
              type="button"
              onClick={close}
              disabled={saving}
              className="inline-flex min-h-11 flex-1 items-center justify-center rounded-xl border border-line px-4 text-sm font-semibold text-fg hover:bg-surface-2 disabled:opacity-50"
            >
              Cancelar
            </button>
            <button
              type="submit"
              disabled={saving || slots.length === 0 || unchanged || !time}
              className="inline-flex min-h-11 flex-1 items-center justify-center rounded-xl bg-accent px-4 text-sm font-bold text-accent-fg disabled:opacity-50"
            >
              {saving ? "Guardando…" : "Confirmar cambio"}
            </button>
          </div>
        </form>
      </section>
    </div>
  );
}
