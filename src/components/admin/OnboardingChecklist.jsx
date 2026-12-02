import { useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import {
  Check,
  Clock,
  Copy,
  Link2,
  Mail,
  Scissors,
  Sparkles,
  X,
} from "lucide-react";

const storageKey = (tenantId) => `turnero_onboarding_${tenantId}`;

function readProgress(tenantId) {
  try {
    return JSON.parse(localStorage.getItem(storageKey(tenantId)) || "{}");
  } catch {
    return {};
  }
}

function writeProgress(tenantId, next) {
  try {
    localStorage.setItem(storageKey(tenantId), JSON.stringify(next));
  } catch {
    /* storage bloqueado */
  }
}

/**
 * Guía post-registro: servicios → horarios → compartir link → email del local.
 * El progreso se guarda en localStorage por comercio.
 */
export function OnboardingChecklist({
  tenant,
  servicesCount = 0,
  schedulesCount = 0,
  publicUrl,
  onCopyLink,
  forceOpen = false,
}) {
  const [progress, setProgress] = useState(() =>
    tenant?.id ? readProgress(tenant.id) : {}
  );

  useEffect(() => {
    if (!tenant?.id) return;
    setProgress(readProgress(tenant.id));
  }, [tenant?.id]);

  const steps = useMemo(() => {
    const hasServices = servicesCount > 0;
    const hasSchedules = schedulesCount > 0;
    const hasNotify = Boolean(tenant?.notify_email);

    return [
      {
        id: "services",
        title: "Revisá tus servicios",
        detail: hasServices
          ? `${servicesCount} servicio${servicesCount === 1 ? "" : "s"} listo${servicesCount === 1 ? "" : "s"}. Ajustá nombres y precios.`
          : "Creá al menos un servicio para que puedan reservar.",
        done: Boolean(progress.services) || hasServices,
        href: "/admin/settings?tab=servicios",
        icon: Scissors,
        cta: "Ir a servicios",
      },
      {
        id: "schedules",
        title: "Confirmá tus horarios",
        detail: hasSchedules
          ? "Ya hay franjas cargadas. Revisá días y horarios de atención."
          : "Sin horarios no se muestran turnos disponibles.",
        done: Boolean(progress.schedules) || hasSchedules,
        href: "/admin/settings?tab=horarios",
        icon: Clock,
        cta: "Ir a horarios",
      },
      {
        id: "share",
        title: "Compartí tu link público",
        detail: publicUrl
          ? `Tu agenda: ${publicUrl.replace(/^https?:\/\//, "")}`
          : "Copiá el enlace y mandalo por WhatsApp o Instagram.",
        done: Boolean(progress.share),
        icon: Link2,
        cta: "Copiar link",
        action: "copy",
      },
      {
        id: "email",
        title: "Email de notificaciones",
        detail: hasNotify
          ? `Copia de reservas a ${tenant.notify_email}`
          : "Opcional: recibí copia de confirmaciones y recordatorios.",
        done: Boolean(progress.email) || hasNotify,
        href: "/admin/settings?tab=comercio",
        icon: Mail,
        cta: hasNotify ? "Listo" : "Configurar email",
      },
    ];
  }, [progress, servicesCount, schedulesCount, tenant, publicUrl]);

  const completed = steps.filter((s) => s.done).length;
  const allDone = completed === steps.length;
  const dismissed = Boolean(progress.dismissed);

  if (!tenant?.id) return null;
  // forceOpen = primer ingreso post-registro; si no, ocultar al completar o descartar
  if (!forceOpen && (dismissed || allDone)) return null;
  if (forceOpen && dismissed && allDone) return null;

  function patch(partial) {
    const next = { ...progress, ...partial };
    setProgress(next);
    writeProgress(tenant.id, next);
  }

  function markDone(id) {
    patch({ [id]: true });
  }

  async function handleStep(step) {
    if (step.action === "copy") {
      await onCopyLink?.();
      markDone("share");
      return;
    }
    if (step.id === "email" && step.done) {
      markDone("email");
    }
  }

  function dismiss() {
    patch({ dismissed: true, services: true, schedules: true, share: progress.share, email: progress.email });
  }

  return (
    <section className="relative overflow-hidden rounded-3xl border border-accent/25 bg-surface p-5 shadow-sm sm:p-6">
      <div
        aria-hidden
        className="pointer-events-none absolute -right-10 -top-10 h-40 w-40 rounded-full bg-accent/15 blur-3xl"
      />
      <div className="relative flex flex-wrap items-start justify-between gap-3">
        <div className="space-y-1">
          <div className="inline-flex items-center gap-1.5 rounded-full border border-accent/20 bg-accent/10 px-2.5 py-1 text-[11px] font-bold uppercase tracking-wider text-accent-text">
            <Sparkles className="h-3.5 w-3.5" aria-hidden />
            Primeros pasos
          </div>
          <h2 className="text-lg font-extrabold tracking-tight">
            Configurá tu agenda en 4 pasos
          </h2>
          <p className="text-sm text-muted">
            {completed} de {steps.length} completados
          </p>
        </div>
        <button
          type="button"
          onClick={dismiss}
          className="rounded-xl border border-line p-2 text-muted transition hover:bg-bg hover:text-fg"
          aria-label="Ocultar guía"
          title="Ocultar"
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      <div className="relative mt-4 h-2 overflow-hidden rounded-full bg-surface-2">
        <div
          className="h-full rounded-full bg-accent transition-all"
          style={{ width: `${(completed / steps.length) * 100}%` }}
        />
      </div>

      <ol className="relative mt-5 grid gap-3 sm:grid-cols-2">
        {steps.map((step, index) => {
          const Icon = step.icon;
          return (
            <li
              key={step.id}
              className={`flex flex-col gap-3 rounded-2xl border p-4 ${
                step.done
                  ? "border-ok/25 bg-ok-soft/40"
                  : "border-line bg-bg/60"
              }`}
            >
              <div className="flex items-start gap-3">
                <span
                  className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-xl ${
                    step.done
                      ? "bg-ok text-white"
                      : "bg-accent/10 text-accent-text"
                  }`}
                >
                  {step.done ? (
                    <Check className="h-4 w-4" aria-hidden />
                  ) : (
                    <Icon className="h-4 w-4" aria-hidden />
                  )}
                </span>
                <div className="min-w-0 flex-1">
                  <p className="text-sm font-bold">
                    <span className="text-muted">{index + 1}. </span>
                    {step.title}
                  </p>
                  <p className="mt-0.5 text-xs leading-5 text-muted">{step.detail}</p>
                </div>
              </div>
              <div className="flex flex-wrap gap-2">
                {step.href ? (
                  <Link
                    to={step.href}
                    onClick={() => markDone(step.id)}
                    className="inline-flex items-center gap-1.5 rounded-xl bg-accent px-3 py-2 text-xs font-bold text-accent-fg"
                  >
                    {step.cta}
                  </Link>
                ) : (
                  <button
                    type="button"
                    onClick={() => handleStep(step)}
                    className="inline-flex items-center gap-1.5 rounded-xl bg-accent px-3 py-2 text-xs font-bold text-accent-fg"
                  >
                    <Copy className="h-3.5 w-3.5" aria-hidden />
                    {step.cta}
                  </button>
                )}
                {!step.done && step.href && (
                  <button
                    type="button"
                    onClick={() => markDone(step.id)}
                    className="rounded-xl border border-line px-3 py-2 text-xs font-semibold text-muted hover:text-fg"
                  >
                    Marcar listo
                  </button>
                )}
              </div>
            </li>
          );
        })}
      </ol>
    </section>
  );
}
