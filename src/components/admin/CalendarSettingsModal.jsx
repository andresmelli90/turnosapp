import { useEffect, useRef, useState } from "react";
import { RotateCcw, Settings2, X } from "lucide-react";
import {
  CALENDAR_DEFAULTS,
  EVENT_FONT_SIZES,
  EVENT_LAYOUTS,
  EVENT_TIME_MODES,
  NOW_LINE_COLORS,
  getDefaultCalendarPrefs,
} from "../../lib/calendarPrefs";

function Switch({ id, checked, onChange }) {
  return (
    <button
      type="button"
      id={id}
      role="switch"
      aria-checked={checked}
      onClick={() => onChange(!checked)}
      className={`relative inline-flex h-7 w-12 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors ${
        checked ? "bg-accent" : "bg-surface-2"
      }`}
    >
      <span
        className={`pointer-events-none inline-block h-6 w-6 transform rounded-full bg-surface shadow-sm transition ${
          checked ? "translate-x-5" : "translate-x-0"
        }`}
      />
    </button>
  );
}

function ColorField({ id, label, hint, value, onChange }) {
  return (
    <div className="flex items-center justify-between gap-3">
      <div className="min-w-0">
        <label htmlFor={id} className="text-sm font-bold text-fg">
          {label}
        </label>
        {hint && <p className="mt-0.5 text-[11px] text-muted">{hint}</p>}
      </div>
      <div className="flex shrink-0 items-center gap-2">
        <span className="hidden font-mono text-[10px] tabular-nums text-muted sm:inline">
          {value}
        </span>
        <input
          id={id}
          type="color"
          value={value}
          onChange={(e) => onChange(e.target.value)}
          className="h-10 w-12 cursor-pointer rounded-lg border border-line bg-bg p-1"
        />
      </div>
    </div>
  );
}

function ChoiceGroup({ label, hint, value, options, onChange }) {
  return (
    <div className="space-y-2">
      <div>
        <p className="text-sm font-bold text-fg">{label}</p>
        {hint && <p className="mt-0.5 text-[11px] text-muted">{hint}</p>}
      </div>
      <div className="flex flex-wrap gap-2">
        {options.map((opt) => {
          const active = value === opt.id;
          return (
            <button
              key={opt.id}
              type="button"
              onClick={() => onChange(opt.id)}
              aria-pressed={active}
              className={`inline-flex min-h-9 items-center rounded-xl border px-3 text-[11px] font-bold transition ${
                active
                  ? "border-fg bg-bg text-fg"
                  : "border-line bg-surface text-muted hover:border-accent/40 hover:text-fg"
              }`}
            >
              {opt.label}
            </button>
          );
        })}
      </div>
    </div>
  );
}

export function CalendarSettingsModal({ open, prefs, onClose, onSave }) {
  const closeRef = useRef(null);
  const [draft, setDraft] = useState(prefs);

  useEffect(() => {
    if (!open) return;
    setDraft(prefs);
    closeRef.current?.focus();
    const onKey = (e) => e.key === "Escape" && onClose?.();
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [open, prefs, onClose]);

  if (!open) return null;

  function patch(partial) {
    setDraft((prev) => ({ ...prev, ...partial }));
  }

  return (
    <div
      className="fixed inset-0 z-[85] flex items-end justify-center bg-black/60 p-0 backdrop-blur-sm sm:items-center sm:p-4"
      onMouseDown={(e) => e.target === e.currentTarget && onClose?.()}
    >
      <section
        role="dialog"
        aria-modal="true"
        aria-labelledby="calendar-settings-title"
        className="pop-in flex max-h-[min(92dvh,100%)] w-full max-w-md flex-col overflow-hidden rounded-t-3xl border border-line bg-surface shadow-2xl sm:rounded-3xl"
      >
        <header className="flex shrink-0 items-start justify-between gap-3 border-b border-line px-5 py-4">
          <div className="min-w-0">
            <p className="flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-muted">
              <Settings2 className="h-3.5 w-3.5" aria-hidden />
              Calendario
            </p>
            <h2
              id="calendar-settings-title"
              className="mt-0.5 text-base font-extrabold text-fg"
            >
              Preferencias de vista
            </h2>
          </div>
          <button
            ref={closeRef}
            type="button"
            onClick={onClose}
            aria-label="Cerrar"
            className="rounded-xl border border-line p-2 text-muted transition hover:bg-surface-2 hover:text-fg"
          >
            <X className="h-4 w-4" />
          </button>
        </header>

        <div className="min-h-0 flex-1 space-y-6 overflow-y-auto px-5 py-5">
          <section className="space-y-4">
            <p className="text-[11px] font-bold uppercase tracking-[0.14em] text-muted">
              Línea “ahora”
            </p>
            <div className="flex items-center justify-between gap-4">
              <div className="min-w-0">
                <label htmlFor="cal-show-now" className="text-sm font-bold text-fg">
                  Mostrar línea de hora actual
                </label>
                <p className="mt-0.5 text-xs text-muted">
                  Solo cuando mirás el día de hoy.
                </p>
              </div>
              <Switch
                id="cal-show-now"
                checked={draft.showNowLine}
                onChange={(v) => patch({ showNowLine: v })}
              />
            </div>

            <div className={draft.showNowLine ? "space-y-3" : "pointer-events-none space-y-3 opacity-45"}>
              <p className="text-sm font-bold text-fg">Color rápido</p>
              <div className="flex flex-wrap gap-2">
                {NOW_LINE_COLORS.map((c) => {
                  const active = draft.nowLineColor === c.value;
                  return (
                    <button
                      key={c.id}
                      type="button"
                      disabled={!draft.showNowLine}
                      onClick={() => patch({ nowLineColor: c.value })}
                      title={c.label}
                      aria-label={c.label}
                      aria-pressed={active}
                      className={`inline-flex h-9 items-center gap-2 rounded-xl border px-2.5 text-[11px] font-bold transition ${
                        active
                          ? "border-fg bg-bg text-fg"
                          : "border-line bg-surface text-muted hover:border-accent/40 hover:text-fg"
                      }`}
                    >
                      <span
                        className="h-3 w-3 rounded-full"
                        style={{ background: c.value }}
                        aria-hidden
                      />
                      {c.label}
                    </button>
                  );
                })}
              </div>
              <ColorField
                id="cal-now-color"
                label="Color personalizado"
                value={draft.nowLineColor || CALENDAR_DEFAULTS.nowLineColor}
                onChange={(v) => patch({ nowLineColor: v })}
              />
            </div>
          </section>

          <section className="space-y-4 border-t border-line pt-5">
            <p className="text-[11px] font-bold uppercase tracking-[0.14em] text-muted">
              Colores del calendario
            </p>
            <ColorField
              id="cal-bg"
              label="Fondo general"
              hint="Marco y superficie del calendario"
              value={draft.bgColor || CALENDAR_DEFAULTS.bgColor}
              onChange={(v) => patch({ bgColor: v })}
            />
            <ColorField
              id="cal-grid-bg"
              label="Fondo de la grilla"
              hint="Área de horarios"
              value={draft.gridBgColor || CALENDAR_DEFAULTS.gridBgColor}
              onChange={(v) => patch({ gridBgColor: v })}
            />
            <ColorField
              id="cal-header-bg"
              label="Fondo del encabezado"
              hint="Nombres de puestos / franja superior"
              value={draft.headerBgColor || CALENDAR_DEFAULTS.headerBgColor}
              onChange={(v) => patch({ headerBgColor: v })}
            />
            <ColorField
              id="cal-header-text"
              label="Texto del encabezado"
              hint="Nombres de puestos en la franja superior"
              value={draft.headerTextColor || CALENDAR_DEFAULTS.headerTextColor}
              onChange={(v) => patch({ headerTextColor: v })}
            />
            <ColorField
              id="cal-text"
              label="Color de texto"
              hint="Textos generales del calendario"
              value={draft.textColor || CALENDAR_DEFAULTS.textColor}
              onChange={(v) => patch({ textColor: v })}
            />
            <ColorField
              id="cal-muted"
              label="Texto secundario"
              hint="Horas del eje y detalles"
              value={draft.mutedTextColor || CALENDAR_DEFAULTS.mutedTextColor}
              onChange={(v) => patch({ mutedTextColor: v })}
            />
            <ColorField
              id="cal-line"
              label="Líneas de la grilla"
              value={draft.gridLineColor || CALENDAR_DEFAULTS.gridLineColor}
              onChange={(v) => patch({ gridLineColor: v })}
            />
          </section>

          <section className="space-y-4 border-t border-line pt-5">
            <p className="text-[11px] font-bold uppercase tracking-[0.14em] text-muted">
              Contenido del turno
            </p>
            <div className="flex items-center justify-between gap-4">
              <div className="min-w-0">
                <label htmlFor="cal-event-time" className="text-sm font-bold text-fg">
                  Horario
                </label>
                <p className="mt-0.5 text-xs text-muted">Mostrar la hora en el cuadro.</p>
              </div>
              <Switch
                id="cal-event-time"
                checked={draft.showEventTime}
                onChange={(v) => patch({ showEventTime: v })}
              />
            </div>
            <div
              className={
                draft.showEventTime ? "space-y-3" : "pointer-events-none space-y-3 opacity-45"
              }
            >
              <ChoiceGroup
                label="Formato de horario"
                value={draft.eventTimeMode || CALENDAR_DEFAULTS.eventTimeMode}
                options={EVENT_TIME_MODES}
                onChange={(v) => patch({ eventTimeMode: v })}
              />
            </div>
            <div className="flex items-center justify-between gap-4">
              <div className="min-w-0">
                <label htmlFor="cal-event-client" className="text-sm font-bold text-fg">
                  Nombre del cliente
                </label>
              </div>
              <Switch
                id="cal-event-client"
                checked={draft.showEventClient}
                onChange={(v) => patch({ showEventClient: v })}
              />
            </div>
            <div className="flex items-center justify-between gap-4">
              <div className="min-w-0">
                <label htmlFor="cal-event-service" className="text-sm font-bold text-fg">
                  Servicio
                </label>
              </div>
              <Switch
                id="cal-event-service"
                checked={draft.showEventService}
                onChange={(v) => patch({ showEventService: v })}
              />
            </div>
            <div className="flex items-center justify-between gap-4">
              <div className="min-w-0">
                <label htmlFor="cal-event-phone" className="text-sm font-bold text-fg">
                  Teléfono
                </label>
                <p className="mt-0.5 text-xs text-muted">
                  Solo si el bloque tiene altura suficiente.
                </p>
              </div>
              <Switch
                id="cal-event-phone"
                checked={draft.showEventPhone}
                onChange={(v) => patch({ showEventPhone: v })}
              />
            </div>
            <div className="flex items-center justify-between gap-4">
              <div className="min-w-0">
                <label htmlFor="cal-status-icons" className="text-sm font-bold text-fg">
                  Iconos de estado
                </label>
                <p className="mt-0.5 text-xs text-muted">
                  Check, seña pendiente, transferencia, etc.
                </p>
              </div>
              <Switch
                id="cal-status-icons"
                checked={draft.showStatusIcons}
                onChange={(v) => patch({ showStatusIcons: v })}
              />
            </div>
            <ChoiceGroup
              label="Disposición"
              hint="Cómo se acomodan los datos dentro del cuadro"
              value={draft.eventLayout || CALENDAR_DEFAULTS.eventLayout}
              options={EVENT_LAYOUTS}
              onChange={(v) => patch({ eventLayout: v })}
            />
            <ChoiceGroup
              label="Tamaño de letra"
              value={draft.eventFontSize || CALENDAR_DEFAULTS.eventFontSize}
              options={EVENT_FONT_SIZES}
              onChange={(v) => patch({ eventFontSize: v })}
            />
          </section>

          <section className="space-y-4 border-t border-line pt-5">
            <p className="text-[11px] font-bold uppercase tracking-[0.14em] text-muted">
              Colores del turno
            </p>
            <div className="flex items-center justify-between gap-4">
              <div className="min-w-0">
                <label htmlFor="cal-station-colors" className="text-sm font-bold text-fg">
                  Colores por puesto
                </label>
                <p className="mt-0.5 text-xs text-muted">
                  Si está apagado, usás un color único para todos los turnos.
                </p>
              </div>
              <Switch
                id="cal-station-colors"
                checked={draft.useStationColors}
                onChange={(v) => patch({ useStationColors: v })}
              />
            </div>
            <div
              className={
                draft.useStationColors
                  ? "pointer-events-none space-y-4 opacity-45"
                  : "space-y-4"
              }
            >
              <ColorField
                id="cal-event-bg"
                label="Fondo del turno"
                value={draft.eventBgColor || CALENDAR_DEFAULTS.eventBgColor}
                onChange={(v) => patch({ eventBgColor: v })}
              />
              <ColorField
                id="cal-event-text"
                label="Texto del turno"
                value={draft.eventTextColor || CALENDAR_DEFAULTS.eventTextColor}
                onChange={(v) => patch({ eventTextColor: v })}
              />
              <ColorField
                id="cal-event-border"
                label="Borde del turno"
                value={draft.eventBorderColor || CALENDAR_DEFAULTS.eventBorderColor}
                onChange={(v) => patch({ eventBorderColor: v })}
              />
            </div>
          </section>

          <section className="space-y-4 border-t border-line pt-5">
            <p className="text-[11px] font-bold uppercase tracking-[0.14em] text-muted">
              Elementos
            </p>
            <div className="flex items-center justify-between gap-4">
              <div className="min-w-0">
                <label htmlFor="cal-closed" className="text-sm font-bold text-fg">
                  Franjas cerradas
                </label>
                <p className="mt-0.5 text-xs text-muted">
                  Sombrea horarios fuera de atención.
                </p>
              </div>
              <Switch
                id="cal-closed"
                checked={draft.showClosedRanges}
                onChange={(v) => patch({ showClosedRanges: v })}
              />
            </div>
          </section>

          <button
            type="button"
            onClick={() => setDraft(getDefaultCalendarPrefs())}
            className="inline-flex min-h-11 w-full items-center justify-center gap-2 rounded-xl border border-line bg-bg px-4 text-sm font-bold text-fg transition hover:border-accent/40 hover:bg-surface-2"
          >
            <RotateCcw className="h-4 w-4 text-muted" aria-hidden />
            Restablecer valores predeterminados
          </button>
        </div>

        <footer className="flex shrink-0 gap-2 border-t border-line px-5 py-4">
          <button
            type="button"
            onClick={onClose}
            className="inline-flex min-h-11 flex-1 items-center justify-center rounded-xl border border-line px-4 text-sm font-semibold text-fg hover:bg-surface-2"
          >
            Cancelar
          </button>
          <button
            type="button"
            onClick={() => onSave?.(draft)}
            className="inline-flex min-h-11 flex-1 items-center justify-center rounded-xl bg-accent px-4 text-sm font-bold text-accent-fg"
          >
            Guardar
          </button>
        </footer>
      </section>
    </div>
  );
}
