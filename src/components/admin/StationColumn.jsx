import { useState } from "react";
import { Check, Edit3, Plus, X, Users, CalendarPlus } from "lucide-react";
import { AppointmentCard } from "./AppointmentCard";

export function StationColumn({
  station,
  appointments,
  emptyLabel,
  appointmentState,
  markingPaidId,
  emailSendingId,
  onAdd,
  onRename,
  onRemind,
  onEmailRemind,
  onMarkPaid,
  onMarkRefund,
  onCancel,
}) {
  const [editing, setEditing] = useState(false);
  const [name, setName] = useState(station.name);
  const [saving, setSaving] = useState(false);

  async function save() {
    const nextName = name.trim();
    if (!nextName) return;

    setSaving(true);
    const ok = await onRename(station.id, nextName);
    setSaving(false);

    if (ok) setEditing(false);
  }

  const iconBtn =
    "inline-flex h-10 w-10 items-center justify-center rounded-lg border border-line/80 bg-bg/70 text-muted transition hover:border-accent/50 hover:bg-surface hover:text-accent-text focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/50 sm:h-8 sm:w-8";

  return (
    <section className="flex min-w-0 flex-col overflow-hidden rounded-2xl border border-line/80 bg-surface shadow-sm shadow-black/[0.025] transition-shadow hover:shadow-md">
      <header className="flex min-h-[68px] items-center justify-between gap-2 border-b border-line/80 bg-gradient-to-r from-bg/80 to-surface px-3.5 py-3 sm:px-4">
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
              title="Guardar"
              className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-ok text-white transition hover:brightness-95 disabled:cursor-not-allowed disabled:opacity-50"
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
              title="Cancelar"
              className={iconBtn}
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        ) : (
          <>
            <div className="flex min-w-0 items-center gap-2.5">
              <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-accent/10 text-accent-text">
                <Users className="h-4 w-4" aria-hidden />
              </div>
              <div className="min-w-0">
                <h3 className="truncate text-sm font-extrabold text-fg">{station.name}</h3>
                <p className="mt-0.5 text-[10px] font-medium text-muted">
                  Puesto de atención
                </p>
              </div>
              <span
                aria-label={`${appointments.length} turnos`}
                className="ml-1 inline-flex h-6 min-w-6 shrink-0 items-center justify-center rounded-lg bg-surface-2 px-1.5 text-[11px] font-bold tabular-nums text-muted"
              >
                {appointments.length}
              </span>
            </div>

            <div className="flex shrink-0 items-center gap-1">
              <button
                type="button"
                onClick={() => onAdd(station.id)}
                aria-label={`Agendar en ${station.name}`}
                title="Agendar turno"
                className="inline-flex h-10 items-center gap-1.5 rounded-lg bg-accent px-2.5 text-xs font-bold text-accent-fg shadow-sm shadow-accent/15 transition hover:-translate-y-0.5 hover:shadow-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/50 sm:h-8"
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
                <Edit3 className="h-3.5 w-3.5" aria-hidden />
              </button>
            </div>
          </>
        )}
      </header>

      <div className="flex-1 space-y-3 bg-bg/30 p-3">
        {appointments.length === 0 ? (
          <div className="flex min-h-44 flex-col items-center justify-center rounded-xl border border-dashed border-line bg-surface/70 px-4 py-7 text-center">
            <div className="flex h-11 w-11 items-center justify-center rounded-2xl bg-surface-2 text-muted">
              <CalendarPlus className="h-5 w-5" aria-hidden />
            </div>
            <p className="mt-3 text-xs font-semibold text-fg">{emptyLabel}</p>
            <p className="mt-1 max-w-[190px] text-[11px] leading-5 text-muted">
              Podés agregar una reserva manualmente a este puesto.
            </p>
            <button
              type="button"
              onClick={() => onAdd(station.id)}
              className="mt-3 inline-flex items-center gap-1.5 rounded-lg px-3 py-2 text-xs font-bold text-accent-text transition hover:bg-accent/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/50"
            >
              <Plus className="h-3.5 w-3.5" aria-hidden />
              Agendar un turno
            </button>
          </div>
        ) : (
          appointments.map((app) => (
            <AppointmentCard
              key={app.id}
              app={app}
              state={appointmentState(app)}
              markingPaid={markingPaidId === app.id}
              emailSending={emailSendingId === app.id}
              onRemind={() => onRemind(app, station.name)}
              onEmailRemind={
                onEmailRemind ? () => onEmailRemind(app) : undefined
              }
              onMarkPaid={() => onMarkPaid(app)}
              onMarkRefund={onMarkRefund ? () => onMarkRefund(app) : undefined}
              onCancel={() => onCancel(app)}
            />
          ))
        )}
      </div>
    </section>
  );
}
