import { useMemo, useState } from "react";
import { CalendarOff, Plus, Trash2 } from "lucide-react";
import { formatDisplayDate, nowInTimezone, DEFAULT_TIMEZONE } from "../../lib/dates";

const INPUT =
  "w-full rounded-xl border border-line bg-bg px-3.5 py-2.5 text-sm text-fg placeholder:text-muted/70 focus:border-accent focus:outline-none focus:ring-2 focus:ring-accent/15 disabled:opacity-60";
const LABEL = "mb-1.5 block text-xs font-semibold text-fg";

function emptyForm(today) {
  return {
    title: "Feriado",
    start_date: today,
    end_date: today,
    all_day: true,
    start_time: "13:00",
    end_time: "14:00",
    station_id: "",
  };
}

function describeBlock(block, stations) {
  const station =
    block.station_id == null
      ? "Todos los puestos"
      : stations.find((s) => s.id === block.station_id)?.name || "Puesto";
  const dates =
    block.start_date === block.end_date
      ? formatDisplayDate(block.start_date)
      : `${formatDisplayDate(block.start_date)} → ${formatDisplayDate(block.end_date)}`;
  const hours =
    block.start_time == null || block.end_time == null
      ? "Todo el día"
      : `${String(block.start_time).slice(0, 5)}–${String(block.end_time).slice(0, 5)}`;
  return { station, dates, hours };
}

export function ScheduleBlocksEditor({
  stations = [],
  blocks = [],
  timeZone = DEFAULT_TIMEZONE,
  saving = false,
  onCreate,
  onDelete,
}) {
  const today = nowInTimezone(timeZone).dateStr;
  const [form, setForm] = useState(() => emptyForm(today));
  const [error, setError] = useState(null);
  const [busyId, setBusyId] = useState(null);

  const upcoming = useMemo(() => {
    return [...(blocks || [])].sort((a, b) =>
      a.start_date === b.start_date
        ? String(a.start_time || "").localeCompare(String(b.start_time || ""))
        : a.start_date.localeCompare(b.start_date)
    );
  }, [blocks]);

  function patch(partial) {
    setForm((prev) => ({ ...prev, ...partial }));
  }

  async function handleSubmit(e) {
    e.preventDefault();
    setError(null);
    const title = form.title.trim() || "Cerrado";
    if (!form.start_date || !form.end_date) {
      setError("Completá las fechas del bloqueo.");
      return;
    }
    if (form.end_date < form.start_date) {
      setError("La fecha de fin no puede ser anterior al inicio.");
      return;
    }
    if (!form.all_day) {
      if (!form.start_time || !form.end_time || form.end_time <= form.start_time) {
        setError("En una franja parcial, la hora de fin debe ser posterior al inicio.");
        return;
      }
    }

    try {
      await onCreate?.({
        title,
        start_date: form.start_date,
        end_date: form.end_date,
        start_time: form.all_day ? null : `${form.start_time}:00`,
        end_time: form.all_day ? null : `${form.end_time}:00`,
        station_id: form.station_id || null,
      });
      setForm(emptyForm(today));
    } catch (err) {
      setError(err?.message || "No se pudo guardar el bloqueo.");
    }
  }

  async function handleDelete(id) {
    setBusyId(id);
    setError(null);
    try {
      await onDelete?.(id);
    } catch (err) {
      setError(err?.message || "No se pudo eliminar el bloqueo.");
    } finally {
      setBusyId(null);
    }
  }

  return (
    <section className="mt-8 space-y-5 rounded-2xl border border-line bg-surface p-5 sm:p-6">
      <header className="flex items-start gap-3">
        <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl bg-warn-soft text-warn">
          <CalendarOff className="h-5 w-5" aria-hidden />
        </span>
        <div className="min-w-0">
          <h3 className="text-base font-extrabold text-fg">Feriados y bloqueos</h3>
          <p className="mt-0.5 text-xs text-muted">
            Cerrá un día, unas vacaciones o una franja (ej. corte de luz) sin tocar el horario
            semanal. La reserva pública no ofrecerá esos huecos.
          </p>
        </div>
      </header>

      <form onSubmit={handleSubmit} className="space-y-4 rounded-2xl border border-line bg-bg/40 p-4">
        <div className="grid gap-3 sm:grid-cols-2">
          <div className="sm:col-span-2">
            <label htmlFor="block-title" className={LABEL}>
              Motivo
            </label>
            <input
              id="block-title"
              value={form.title}
              onChange={(e) => patch({ title: e.target.value })}
              className={INPUT}
              placeholder="Feriado, vacaciones, mantenimiento…"
              disabled={saving}
              maxLength={80}
            />
          </div>
          <div>
            <label htmlFor="block-start" className={LABEL}>
              Desde
            </label>
            <input
              id="block-start"
              type="date"
              value={form.start_date}
              onChange={(e) =>
                patch({
                  start_date: e.target.value,
                  end_date:
                    form.end_date < e.target.value ? e.target.value : form.end_date,
                })
              }
              className={INPUT}
              disabled={saving}
              required
            />
          </div>
          <div>
            <label htmlFor="block-end" className={LABEL}>
              Hasta
            </label>
            <input
              id="block-end"
              type="date"
              min={form.start_date}
              value={form.end_date}
              onChange={(e) => patch({ end_date: e.target.value })}
              className={INPUT}
              disabled={saving}
              required
            />
          </div>
          <div className="sm:col-span-2">
            <label htmlFor="block-station" className={LABEL}>
              Alcance
            </label>
            <select
              id="block-station"
              value={form.station_id}
              onChange={(e) => patch({ station_id: e.target.value })}
              className={INPUT}
              disabled={saving}
            >
              <option value="">Todos los puestos</option>
              {stations.map((s) => (
                <option key={s.id} value={s.id}>
                  Solo {s.name}
                </option>
              ))}
            </select>
          </div>
        </div>

        <label className="flex cursor-pointer items-center justify-between gap-3 rounded-xl border border-line bg-surface px-3 py-3">
          <span>
            <span className="block text-sm font-bold text-fg">Día completo</span>
            <span className="text-[11px] text-muted">
              Si lo apagás, podés cerrar solo una franja horaria.
            </span>
          </span>
          <input
            type="checkbox"
            checked={form.all_day}
            onChange={(e) => patch({ all_day: e.target.checked })}
            className="h-5 w-5 accent-[var(--accent)]"
            disabled={saving}
          />
        </label>

        {!form.all_day && (
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label htmlFor="block-time-start" className={LABEL}>
                Desde hora
              </label>
              <input
                id="block-time-start"
                type="time"
                value={form.start_time}
                onChange={(e) => patch({ start_time: e.target.value })}
                className={INPUT}
                disabled={saving}
                required
              />
            </div>
            <div>
              <label htmlFor="block-time-end" className={LABEL}>
                Hasta hora
              </label>
              <input
                id="block-time-end"
                type="time"
                value={form.end_time}
                onChange={(e) => patch({ end_time: e.target.value })}
                className={INPUT}
                disabled={saving}
                required
              />
            </div>
          </div>
        )}

        {error ? (
          <p role="alert" className="rounded-xl border border-bad/30 bg-bad-soft px-3 py-2 text-xs text-bad">
            {error}
          </p>
        ) : null}

        <button
          type="submit"
          disabled={saving}
          className="inline-flex min-h-11 w-full items-center justify-center gap-2 rounded-xl bg-accent px-4 text-sm font-bold text-accent-fg disabled:opacity-50"
        >
          <Plus className="h-4 w-4" aria-hidden />
          {saving ? "Guardando…" : "Agregar bloqueo"}
        </button>
      </form>

      <div className="space-y-2">
        <p className="text-[11px] font-bold uppercase tracking-[0.14em] text-muted">
          Bloqueos cargados
        </p>
        {upcoming.length === 0 ? (
          <p className="rounded-xl border border-dashed border-line px-3 py-4 text-center text-xs text-muted">
            Todavía no hay feriados ni bloqueos.
          </p>
        ) : (
          <ul className="space-y-2">
            {upcoming.map((block) => {
              const info = describeBlock(block, stations);
              return (
                <li
                  key={block.id}
                  className="flex items-start justify-between gap-3 rounded-xl border border-line bg-bg/50 px-3 py-3"
                >
                  <div className="min-w-0">
                    <p className="truncate text-sm font-bold text-fg">{block.title}</p>
                    <p className="mt-0.5 text-[11px] text-muted">
                      {info.dates} · {info.hours} · {info.station}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => handleDelete(block.id)}
                    disabled={busyId === block.id || saving}
                    aria-label={`Eliminar ${block.title}`}
                    className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-line text-muted transition hover:border-bad/40 hover:bg-bad-soft hover:text-bad disabled:opacity-50"
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </section>
  );
}
