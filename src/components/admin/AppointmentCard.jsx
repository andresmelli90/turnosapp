import { memo } from "react";
import {
  Check,
  Clock3,
  Mail,
  MessageCircle,
  Phone,
  Trash2,
  UserRound,
  Scissors,
  CircleCheck,
  AlertCircle,
  RotateCcw,
} from "lucide-react";
import { getDepositBadge } from "./depositBadge";
import { whatsappUrl } from "../../lib/format";

/** state: "past" | "now" | "next" | "later" (solo para el día de hoy) */
function AppointmentCardInner({
  app,
  state = "later",
  markingPaid,
  emailSending,
  onRemind,
  onEmailRemind,
  onMarkPaid,
  onMarkRefund,
  onCancel,
}) {
  const badge = getDepositBadge(app);
  const hasPhone =
    Boolean(app.client_phone) && app.client_phone !== "Sin teléfono";
  const canRemind = hasPhone && Boolean(whatsappUrl(app.client_phone, "x"));
  const canEmail = Boolean(app.client_email);
  const emailSent = Boolean(app.email_reminder_sent_at);
  const needsRefund = badge.key === "refund";

  const stateStyles = {
    now: "border-accent/70 bg-accent/[0.045] shadow-md shadow-accent/[0.06] ring-1 ring-accent/30",
    next: "border-accent/40 bg-surface shadow-sm shadow-accent/[0.04]",
    past: "border-line/70 bg-bg/40 opacity-65",
    later: "border-line bg-surface shadow-sm shadow-black/[0.02]",
  };

  const status = {
    now: {
      label: "En curso",
      className: "border border-accent/20 bg-accent text-accent-fg",
      dot: "bg-accent-fg",
    },
    next: {
      label: "Próximo",
      className: "border border-accent/30 bg-accent/10 text-accent-text",
      dot: "bg-accent",
    },
  }[state];

  const showService = Boolean(app.services?.name);
  const isPaid = badge.key === "paid";
  const hasDeposit = badge.key !== "none";
  const markPaidLabel =
    badge.key === "transfer_reported" || app.deposit_method === "alias"
      ? "Confirmar transferencia"
      : "Marcar paga";

  return (
    <article
      className={`group relative overflow-hidden rounded-2xl border p-3.5 transition-all duration-200 motion-safe:hover:-translate-y-0.5 hover:shadow-md sm:p-4 ${stateStyles[state] || stateStyles.later}`}
      aria-label={`Turno de ${app.client_name} de ${app.start_time.slice(0, 5)} a ${app.end_time.slice(0, 5)}`}
    >
      {state === "now" && (
        <span
          aria-hidden="true"
          className="absolute inset-y-0 left-0 w-1 rounded-l-2xl bg-accent"
        />
      )}

      <div className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="inline-flex items-center gap-2 rounded-xl bg-accent/10 px-2.5 py-1.5 text-accent-text">
            <Clock3 className="h-3.5 w-3.5" aria-hidden />
            <span className="text-xs font-extrabold tabular-nums tracking-wide">
              {app.start_time.slice(0, 5)}
              <span className="mx-1 opacity-60">–</span>
              {app.end_time.slice(0, 5)}
            </span>
          </div>

          {status ? (
            <span
              className={`inline-flex items-center gap-1.5 rounded-full px-2 py-1 text-[11px] font-extrabold uppercase tracking-wider ${status.className}`}
            >
              <span
                className={`h-1.5 w-1.5 rounded-full ${status.dot} ${state === "now" ? "animate-pulse" : ""}`}
              />
              {status.label}
            </span>
          ) : state === "past" ? (
            <span className="rounded-full bg-surface-2 px-2 py-1 text-[11px] font-bold uppercase tracking-wider text-muted">
              Finalizado
            </span>
          ) : (
            <span className="rounded-full bg-surface-2 px-2 py-1 text-[11px] font-bold uppercase tracking-wider text-muted">
              Agendado
            </span>
          )}
        </div>

        <div className="flex min-w-0 items-start gap-2.5">
          <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-surface-2 text-muted">
            <UserRound className="h-4 w-4" aria-hidden />
          </div>
          <div className="min-w-0 flex-1 pt-0.5">
            <h4 className="truncate text-sm font-extrabold leading-tight text-fg">
              {app.client_name}
            </h4>

            {showService && (
              <p className="mt-1 flex min-w-0 items-center gap-1.5 text-xs text-muted">
                <Scissors className="h-3 w-3 shrink-0" aria-hidden />
                <span className="truncate">{app.services.name}</span>
              </p>
            )}

            {hasPhone ? (
              <p className="mt-1 flex items-center gap-1.5 text-[11px] font-medium tabular-nums text-muted">
                <Phone className="h-3 w-3 shrink-0" aria-hidden />
                <span className="truncate">{app.client_phone}</span>
              </p>
            ) : (
              <p className="mt-1 flex items-center gap-1.5 text-[11px] text-muted">
                <AlertCircle className="h-3 w-3 shrink-0" aria-hidden />
                Sin teléfono registrado
              </p>
            )}
          </div>
        </div>

        <div className="flex items-center justify-between gap-2 border-t border-line/70 pt-3">
          <span className="text-[11px] font-bold uppercase tracking-wider text-muted">
            Estado de seña
          </span>
          <span
            className={`inline-flex max-w-[65%] items-center gap-1.5 rounded-full border px-2.5 py-1 text-[11px] font-bold ${badge.cls}`}
          >
            {isPaid ? (
              <CircleCheck className="h-3 w-3 shrink-0" aria-hidden />
            ) : (
              <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-current opacity-70" />
            )}
            <span className="truncate">{badge.label}</span>
          </span>
        </div>

        <div className="space-y-2 border-t border-line/70 pt-3">
          <div className="flex flex-col gap-2">
            <button
              type="button"
              disabled={!canRemind}
              onClick={onRemind}
              title={
                canRemind
                  ? app.reminder_sent
                    ? "Reenviar recordatorio por WhatsApp"
                    : "Enviar recordatorio por WhatsApp"
                  : "Este turno no tiene un teléfono válido"
              }
              className={`inline-flex min-h-9 w-full items-center justify-center gap-1.5 rounded-xl border px-2.5 py-2 text-[11px] font-bold transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/50 disabled:cursor-not-allowed disabled:opacity-40 ${
                app.reminder_sent
                  ? "border-ok/25 bg-ok-soft text-ok hover:border-ok/40"
                  : "border-line bg-bg/70 text-fg hover:border-ok/40 hover:bg-ok-soft hover:text-ok"
              }`}
            >
              <MessageCircle className="h-3.5 w-3.5 shrink-0" aria-hidden />
              <span className="truncate">
                {app.reminder_sent
                  ? "Reenviar recordatorio por WhatsApp"
                  : "Enviar recordatorio por WhatsApp"}
              </span>
            </button>

            {onEmailRemind && (
              <button
                type="button"
                disabled={!canEmail || emailSending}
                onClick={onEmailRemind}
                title={
                  canEmail
                    ? emailSent
                      ? "Reenviar recordatorio por email"
                      : "Enviar recordatorio por email"
                    : "Este turno no tiene email"
                }
                className={`inline-flex min-h-9 w-full items-center justify-center gap-1.5 rounded-xl border px-2.5 py-2 text-[11px] font-bold transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/50 disabled:cursor-not-allowed disabled:opacity-40 ${
                  emailSent
                    ? "border-ok/25 bg-ok-soft text-ok hover:border-ok/40"
                    : "border-line bg-bg/70 text-fg hover:border-accent/40 hover:bg-accent-soft hover:text-accent-text"
                }`}
              >
                <Mail className="h-3.5 w-3.5 shrink-0" aria-hidden />
                <span className="truncate">
                  {emailSending
                    ? "Enviando…"
                    : emailSent
                      ? "Reenviar recordatorio por email"
                      : "Enviar recordatorio por email"}
                </span>
              </button>
            )}
          </div>

          <div className="flex items-center gap-2">
          {needsRefund && onMarkRefund && (
            <button
              type="button"
              onClick={onMarkRefund}
              title="Marcar devolución de seña como hecha"
              className="inline-flex min-h-9 flex-1 items-center justify-center gap-1.5 rounded-xl border border-bad/25 bg-bad-soft px-2.5 py-2 text-[11px] font-bold text-bad transition-all hover:border-bad/50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-bad/40"
            >
              <RotateCcw className="h-3.5 w-3.5" aria-hidden />
              <span>Devuelta</span>
            </button>
          )}

          {!isPaid && hasDeposit && !needsRefund && (
            <button
              type="button"
              disabled={markingPaid}
              onClick={onMarkPaid}
              title={markPaidLabel}
              className="inline-flex min-h-9 flex-1 items-center justify-center gap-1.5 rounded-xl border border-ok/25 bg-ok-soft px-2.5 py-2 text-[11px] font-bold text-ok transition-all hover:border-ok/50 hover:shadow-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ok/40 disabled:cursor-wait disabled:opacity-50"
            >
              <Check className="h-3.5 w-3.5" aria-hidden />
              <span>{markingPaid ? "Guardando..." : markPaidLabel}</span>
            </button>
          )}

          <button
            type="button"
            onClick={onCancel}
            aria-label={`Cancelar turno de ${app.client_name}`}
            title="Cancelar turno"
            className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-line bg-bg/70 text-muted transition-all hover:border-bad/40 hover:bg-bad-soft hover:text-bad focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-bad/40"
          >
            <Trash2 className="h-4 w-4" aria-hidden />
          </button>
          </div>
        </div>
      </div>
    </article>
  );
}

export const AppointmentCard = memo(AppointmentCardInner);
