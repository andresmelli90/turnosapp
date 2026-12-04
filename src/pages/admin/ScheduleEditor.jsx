import { useEffect, useMemo, useState } from "react";
import { Clock, Save, Check } from "lucide-react";

const INPUT_CLASS =
  "w-full rounded-xl border border-line bg-bg px-3.5 py-2.5 text-sm text-fg placeholder:text-muted/70 focus:border-accent focus:outline-none focus:ring-2 focus:ring-accent/15";

const PRIMARY_BTN =
  "inline-flex items-center justify-center gap-2 rounded-xl bg-accent px-4 py-2.5 text-sm font-bold text-accent-fg disabled:opacity-50";

const DAYS = [
  { day_of_week: 1, label: "Lunes" },
  { day_of_week: 2, label: "Martes" },
  { day_of_week: 3, label: "Miércoles" },
  { day_of_week: 4, label: "Jueves" },
  { day_of_week: 5, label: "Viernes" },
  { day_of_week: 6, label: "Sábado" },
  { day_of_week: 0, label: "Domingo" },
];

function buildDayRows(schedules, sourceStationId) {
  const filtered = schedules.filter((s) =>
    sourceStationId === "general" ? s.station_id === null : s.station_id === sourceStationId
  );

  return DAYS.map((d) => {
    const match = filtered.find((s) => s.day_of_week === d.day_of_week);
    return {
      day_of_week: d.day_of_week,
      label: d.label,
      enabled: Boolean(match),
      start_time: match ? match.start_time.slice(0, 5) : "09:00",
      end_time: match ? match.end_time.slice(0, 5) : "19:00",
    };
  });
}

function stationHasCustom(schedules, stationId) {
  return schedules.some((s) => s.station_id === stationId);
}

export function ScheduleEditor({
  stations = [],
  schedules = [],
  onSaveSchedules,
  saving = false,
}) {
  const [targetStationId, setTargetStationId] = useState("general");
  const [useGeneral, setUseGeneral] = useState(true);
  const [rows, setRows] = useState(() => buildDayRows(schedules, "general"));
  const [savedFeedback, setSavedFeedback] = useState(false);

  const isStationTarget = targetStationId !== "general";

  const generalPreview = useMemo(
    () => buildDayRows(schedules, "general"),
    [schedules]
  );

  // Al cambiar puesto o al refrescar schedules: sincronizar modo + filas
  useEffect(() => {
    if (targetStationId === "general") {
      setUseGeneral(true);
      setRows(buildDayRows(schedules, "general"));
      return;
    }
    const custom = stationHasCustom(schedules, targetStationId);
    setUseGeneral(!custom);
    setRows(
      custom
        ? buildDayRows(schedules, targetStationId)
        : buildDayRows(schedules, "general")
    );
  }, [schedules, targetStationId]);

  function handleToggleUseGeneral(checked) {
    setUseGeneral(checked);
    if (checked) {
      setRows(buildDayRows(schedules, "general"));
    } else if (!stationHasCustom(schedules, targetStationId)) {
      // Arranca copiando el general como plantilla editable
      setRows(buildDayRows(schedules, "general"));
    } else {
      setRows(buildDayRows(schedules, targetStationId));
    }
  }

  function toggleDay(dayOfWeek) {
    setRows((prev) =>
      prev.map((r) => (r.day_of_week === dayOfWeek ? { ...r, enabled: !r.enabled } : r))
    );
  }

  function updateTime(dayOfWeek, field, value) {
    setRows((prev) =>
      prev.map((r) => (r.day_of_week === dayOfWeek ? { ...r, [field]: value } : r))
    );
  }

  async function handleSubmit(e) {
    e.preventDefault();

    if (isStationTarget && useGeneral) {
      await onSaveSchedules(targetStationId, []);
      setSavedFeedback(true);
      setTimeout(() => setSavedFeedback(false), 2500);
      return;
    }

    const activeBlocks = rows
      .filter((r) => r.enabled && r.start_time < r.end_time)
      .map((r) => ({
        station_id: targetStationId === "general" ? null : targetStationId,
        day_of_week: r.day_of_week,
        start_time: `${r.start_time}:00`,
        end_time: `${r.end_time}:00`,
      }));

    await onSaveSchedules(targetStationId, activeBlocks);
    setSavedFeedback(true);
    setTimeout(() => setSavedFeedback(false), 2500);
  }

  const showDayEditor = !isStationTarget || !useGeneral;
  const showGeneralPreview = isStationTarget && useGeneral;

  return (
    <section className="rounded-2xl border border-line bg-surface p-5 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2 text-fg">
          <Clock className="h-4 w-4 text-accent-text" />
          <h2 className="text-sm font-semibold">Horarios de atención</h2>
        </div>

        <select
          value={targetStationId}
          onChange={(e) => setTargetStationId(e.target.value)}
          className={`${INPUT_CLASS} w-auto py-1.5 text-xs`}
        >
          <option value="general">Horario general del local</option>
          {stations
            .filter((s) => s.is_active)
            .map((st) => (
              <option key={st.id} value={st.id}>
                Solo {st.name}
              </option>
            ))}
        </select>
      </div>

      {isStationTarget ? (
        <label className="flex cursor-pointer items-start gap-3 rounded-xl border border-line bg-bg p-3.5">
          <input
            type="checkbox"
            checked={useGeneral}
            onChange={(e) => handleToggleUseGeneral(e.target.checked)}
            className="mt-0.5 h-4 w-4 shrink-0 rounded accent-accent"
          />
          <span className="min-w-0">
            <span className="block text-sm font-medium text-fg">
              Usar horario general del local
            </span>
            <span className="mt-0.5 block text-xs text-muted">
              {useGeneral
                ? "Este puesto sigue el horario general. Desmarcá para definir uno propio."
                : "Este puesto usa su propio horario. Los días sin marcar quedan cerrados (no hereda el general)."}
            </span>
          </span>
        </label>
      ) : (
        <p className="text-xs text-muted">
          Aplica a todos los puestos que usen el horario general del local.
        </p>
      )}

      {showGeneralPreview && (
        <div className="rounded-xl border border-dashed border-line bg-bg/60 px-4 py-3">
          <p className="mb-2 text-[11px] font-bold uppercase tracking-wider text-muted">
            Vista del horario general
          </p>
          <ul className="space-y-1.5">
            {generalPreview.map((row) => (
              <li
                key={row.day_of_week}
                className="flex items-center justify-between gap-3 text-xs"
              >
                <span className={row.enabled ? "font-medium text-fg" : "text-muted"}>
                  {row.label}
                </span>
                <span className="tabular-nums text-muted">
                  {row.enabled
                    ? `${row.start_time} – ${row.end_time}`
                    : "Cerrado"}
                </span>
              </li>
            ))}
          </ul>
        </div>
      )}

      <form onSubmit={handleSubmit} className="space-y-2.5">
        {showDayEditor && (
          <div className="divide-y divide-line rounded-xl border border-line bg-bg">
            {rows.map((row) => {
              const invalidRange = row.enabled && row.start_time >= row.end_time;
              return (
                <div
                  key={row.day_of_week}
                  className="flex flex-wrap items-center justify-between gap-3 px-4 py-2.5"
                >
                  <label className="flex min-w-[120px] cursor-pointer select-none items-center gap-2.5">
                    <input
                      type="checkbox"
                      checked={row.enabled}
                      onChange={() => toggleDay(row.day_of_week)}
                      className="h-4 w-4 rounded accent-accent"
                    />
                    <span
                      className={`text-sm font-medium ${
                        row.enabled ? "text-fg" : "text-muted"
                      }`}
                    >
                      {row.label}
                    </span>
                  </label>

                  {row.enabled ? (
                    <div className="flex w-full flex-col gap-2 sm:w-auto sm:flex-row sm:items-center">
                      <div className="flex items-center gap-2">
                        <input
                          type="time"
                          value={row.start_time}
                          onChange={(e) =>
                            updateTime(row.day_of_week, "start_time", e.target.value)
                          }
                          className="min-h-10 flex-1 rounded-lg border border-line bg-surface px-2.5 py-2 text-sm text-fg focus:border-accent focus:outline-none focus:ring-2 focus:ring-accent/15 sm:min-h-0 sm:flex-none sm:py-1 sm:text-xs"
                        />
                        <span className="text-xs text-muted">a</span>
                        <input
                          type="time"
                          value={row.end_time}
                          onChange={(e) =>
                            updateTime(row.day_of_week, "end_time", e.target.value)
                          }
                          className="min-h-10 flex-1 rounded-lg border border-line bg-surface px-2.5 py-2 text-sm text-fg focus:border-accent focus:outline-none focus:ring-2 focus:ring-accent/15 sm:min-h-0 sm:flex-none sm:py-1 sm:text-xs"
                        />
                      </div>
                      {invalidRange && (
                        <span className="text-[11px] text-bad">Fin debe ser mayor</span>
                      )}
                    </div>
                  ) : (
                    <span className="text-xs text-muted">Cerrado</span>
                  )}
                </div>
              );
            })}
          </div>
        )}

        <div className="flex items-center justify-end gap-3 pt-1">
          {savedFeedback && (
            <span className="inline-flex items-center gap-1 text-xs text-ok">
              <Check className="h-3.5 w-3.5" />
              Horarios actualizados
            </span>
          )}
          <button type="submit" disabled={saving} className={`${PRIMARY_BTN} text-xs py-2`}>
            <Save className="h-3.5 w-3.5" />
            {saving
              ? "Guardando..."
              : isStationTarget && useGeneral
                ? "Usar horario general"
                : "Guardar horarios"}
          </button>
        </div>
      </form>
    </section>
  );
}
