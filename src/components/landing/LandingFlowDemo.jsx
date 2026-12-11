import { useEffect, useState } from "react";
import { AlertTriangle, Pause, Play } from "lucide-react";
import { APP_NAME } from "../../lib/brand";

const SCENES = [
  {
    id: "book",
    label: "1 · Reserva",
    caption: "El cliente elige servicio, día y horario en tu link público.",
  },
  {
    id: "pay",
    label: "2 · Seña",
    caption: "Paga con Mercado Pago o transfiere al alias que configuraste.",
  },
  {
    id: "report",
    label: "3 · Aviso",
    caption: "Si eligió alias, informa la transferencia y puede dejar una referencia.",
  },
  {
    id: "admin",
    label: "4 · Panel",
    caption: "Vos ves la seña por confirmar y la acreditás en un toque.",
  },
];

const SCENE_MS = 3800;

export function LandingFlowDemo() {
  const [index, setIndex] = useState(0);
  const [playing, setPlaying] = useState(true);

  useEffect(() => {
    if (!playing) return;
    const t = setTimeout(() => {
      setIndex((i) => (i + 1) % SCENES.length);
    }, SCENE_MS);
    return () => clearTimeout(t);
  }, [index, playing]);

  const scene = SCENES[index];

  return (
    <div className="mx-auto w-full max-w-4xl">
      <div className="overflow-hidden rounded-[1.5rem] border border-line bg-ink shadow-panel">
        <div className="flex items-center justify-between gap-3 border-b border-white/10 px-4 py-3 sm:px-5">
          <div className="flex min-w-0 items-center gap-2">
            <span className="h-2.5 w-2.5 rounded-full bg-[#ff5f57]" aria-hidden />
            <span className="h-2.5 w-2.5 rounded-full bg-[#febc2e]" aria-hidden />
            <span className="h-2.5 w-2.5 rounded-full bg-[#28c840]" aria-hidden />
            <p className="ml-2 truncate text-[11px] font-semibold text-cream/60">
              Flujo {APP_NAME} · {scene.label}
            </p>
          </div>
          <button
            type="button"
            onClick={() => setPlaying((p) => !p)}
            className="inline-flex min-h-9 items-center gap-1.5 rounded-lg border border-white/10 bg-white/5 px-2.5 text-[11px] font-bold text-cream/90 transition hover:bg-white/10"
            aria-pressed={playing}
          >
            {playing ? (
              <Pause className="h-3.5 w-3.5" aria-hidden />
            ) : (
              <Play className="h-3.5 w-3.5" aria-hidden />
            )}
            {playing ? "Pausa" : "Play"}
          </button>
        </div>

        <div className="relative bg-bg px-3 py-4 sm:px-6 sm:py-6">
          <div
            key={scene.id}
            className="land-demo-frame mx-auto max-w-md"
            aria-live="polite"
          >
            {scene.id === "book" && <SceneBook />}
            {scene.id === "pay" && <ScenePay />}
            {scene.id === "report" && <SceneReport />}
            {scene.id === "admin" && <SceneAdmin />}
          </div>

          <div className="mx-auto mt-5 flex max-w-md gap-1.5" aria-hidden>
            {SCENES.map((s, i) => (
              <div
                key={s.id}
                className="h-1 flex-1 overflow-hidden rounded-full bg-line"
              >
                <div
                  className={`h-full rounded-full bg-accent ${
                    i < index ? "w-full" : i === index && playing ? "land-demo-progress" : i === index ? "w-full" : "w-0"
                  }`}
                  style={
                    i === index && playing
                      ? { animationDuration: `${SCENE_MS}ms` }
                      : undefined
                  }
                />
              </div>
            ))}
          </div>
        </div>
      </div>

      <div className="mt-5 flex flex-wrap items-center justify-between gap-3">
        <p className="max-w-xl text-sm font-medium leading-relaxed text-muted">
          {scene.caption}
        </p>
        <div className="flex flex-wrap gap-1.5" role="tablist" aria-label="Escenas del flujo">
          {SCENES.map((s, i) => (
            <button
              key={s.id}
              type="button"
              role="tab"
              aria-selected={i === index}
              onClick={() => {
                setIndex(i);
                setPlaying(false);
              }}
              className={`rounded-lg px-2.5 py-1.5 text-[11px] font-bold transition ${
                i === index
                  ? "bg-ink text-cream"
                  : "bg-surface-2 text-muted hover:text-ink"
              }`}
            >
              {s.label}
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}

function PhoneShell({ title, children, badge }) {
  return (
    <div className="overflow-hidden rounded-[1.25rem] border border-line bg-surface shadow-panel">
      <div className="flex items-center justify-between border-b border-line px-4 py-3">
        <div className="min-w-0">
          <p className="font-display text-sm font-bold tracking-tight text-ink">
            {title}
          </p>
          <p className="text-[10px] font-medium text-muted">nivaturnos.app/barberia-norte</p>
        </div>
        {badge && (
          <span className="rounded-md bg-accent px-2 py-0.5 text-[10px] font-extrabold text-accent-fg">
            {badge}
          </span>
        )}
      </div>
      <div className="space-y-4 p-4">{children}</div>
    </div>
  );
}

function SceneBook() {
  return (
    <PhoneShell title="Barbería Norte" badge="Reserva">
      <div>
        <p className="mb-2 text-[10px] font-bold uppercase tracking-[0.12em] text-muted">
          Servicio
        </p>
        <div className="rounded-xl bg-accent px-3 py-2.5 text-xs font-bold text-accent-fg">
          Corte clásico · 30 min · $12.000
        </div>
      </div>
      <div>
        <p className="mb-2 text-[10px] font-bold uppercase tracking-[0.12em] text-muted">
          Hoy · horarios
        </p>
        <div className="grid grid-cols-3 gap-1.5">
          {["10:00", "10:30", "11:00", "11:30", "12:00", "16:30"].map((t, i) => (
            <span
              key={t}
              className={`rounded-lg px-1.5 py-2 text-center text-[11px] font-bold tabular-nums ${
                i === 2 ? "bg-ink text-cream" : "border border-line text-ink"
              }`}
            >
              {t}
            </span>
          ))}
        </div>
      </div>
      <div className="rounded-xl bg-accent px-3 py-3 text-center text-xs font-extrabold text-accent-fg">
        Continuar · seña $5.000
      </div>
    </PhoneShell>
  );
}

function ScenePay() {
  return (
    <PhoneShell title="Pago de la seña" badge="Seña">
      <p className="text-sm font-semibold text-fg">
        ¿Cómo pagás la seña de $5.000?
      </p>
      <div className="space-y-2">
        <div className="rounded-xl border border-line px-3 py-3">
          <p className="text-xs font-bold text-fg">Mercado Pago</p>
          <p className="mt-0.5 text-[11px] text-muted">Pago online al instante</p>
        </div>
        <div className="rounded-xl border-2 border-accent bg-accent-soft/80 px-3 py-3">
          <p className="text-xs font-bold text-fg">Transferencia al alias</p>
          <p className="mt-0.5 text-[11px] text-muted">Te mostramos el alias y el monto</p>
        </div>
      </div>
      <div className="rounded-xl bg-accent px-3 py-3 text-center text-xs font-extrabold text-accent-fg">
        Reservar y ver alias
      </div>
    </PhoneShell>
  );
}

function SceneReport() {
  return (
    <PhoneShell title="Transferí la seña" badge="Alias">
      <div className="space-y-2 rounded-xl border border-line bg-surface-2 px-3 py-3">
        <div className="flex justify-between gap-2 text-xs">
          <span className="text-muted">Monto</span>
          <span className="font-extrabold text-fg">$5.000</span>
        </div>
        <div className="flex justify-between gap-2 text-xs">
          <span className="text-muted">Alias</span>
          <span className="font-extrabold text-fg">barberia.norte.mp</span>
        </div>
      </div>
      <div>
        <p className="mb-1.5 text-[10px] font-bold uppercase tracking-[0.12em] text-muted">
          Nº de operación (opcional)
        </p>
        <div className="rounded-xl border border-line bg-surface px-3 py-2.5 text-xs font-semibold text-fg">
          71234567890
        </div>
      </div>
      <div className="rounded-xl bg-accent px-3 py-3 text-center text-xs font-extrabold text-accent-fg">
        Ya transferí
      </div>
    </PhoneShell>
  );
}

function SceneAdmin() {
  return (
    <div className="overflow-hidden rounded-[1.25rem] border border-line bg-surface shadow-panel">
      <div className="flex items-center justify-between border-b border-line bg-ink px-4 py-3">
        <div>
          <p className="font-display text-sm font-bold text-cream">Barbería Norte</p>
          <p className="text-[10px] font-medium text-cream/65">Panel de administración</p>
        </div>
        <span className="relative inline-flex items-center gap-1.5 rounded-lg border border-accent/40 bg-accent px-2.5 py-1.5 text-[10px] font-extrabold text-accent-fg">
          Por confirmar
          <span className="inline-flex h-4 min-w-4 items-center justify-center rounded-full bg-cream text-[9px] text-fg">
            1
          </span>
        </span>
      </div>
      <div className="space-y-3 p-4">
        <div className="rounded-xl border border-accent/30 bg-accent-soft/50 px-3 py-3">
          <div className="flex items-start justify-between gap-2">
            <div>
              <p className="text-sm font-extrabold text-fg">Juan Pérez</p>
              <p className="mt-0.5 text-[11px] text-muted">Hoy · 11:00 hs · Corte clásico</p>
              <p className="mt-1 text-[11px] font-bold text-accent-text">
                Seña $5.000 · Ref: 71234567890
              </p>
            </div>
            <AlertTriangle className="h-4 w-4 shrink-0 text-warn" aria-hidden />
          </div>
          <div className="mt-3 rounded-lg bg-ok px-3 py-2 text-center text-[11px] font-extrabold text-white">
            Confirmar transferencia
          </div>
        </div>
        <p className="text-center text-[11px] font-medium text-muted">
          Al confirmar, el cliente recibe email y podés avisar por WhatsApp.
        </p>
      </div>
    </div>
  );
}
