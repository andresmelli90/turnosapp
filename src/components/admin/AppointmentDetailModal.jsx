import { useEffect, useRef, useState } from "react";
import {
  CalendarClock,
  Check,
  ClipboardCopy,
  Clock3,
  Mail,
  MessageCircle,
  Phone,
  Scissors,
  Trash2,
  UserRound,
  X,
  CircleCheck,
  RotateCcw,
  MapPin,
} from "lucide-react";
import { formatLongDate } from "../../lib/dates";
import { whatsappUrl } from "../../lib/format";
import { formatBookingCode, manageBookingUrl } from "../../lib/bookingCode";
import { formatCustomFieldValue } from "../booking/CustomFieldsInputs";
import { getAppointmentStatusIcon, getDepositBadge } from "./depositBadge";

/**
 * Modal para gestionar un turno desde vistas calendario (día / semana).
 * Reutiliza las mismas acciones que la tarjeta de la vista por puestos.
 */
export function AppointmentDetailModal({
  open,
  app,
  stationName,
  clientFields = [],
  markingPaid,
  emailSending,
  onClose,
  onRemind,
  onEmailRemind,
  onMarkPaid,
  onMarkRefund,
  onReschedule,
  onCancel,
}) {
  const closeRef = useRef(null);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;
  const [copiedCode, setCopiedCode] = useState(false);

  // Solo enfocar al abrir; no en cada re-render (p.ej. al tipear Motivo en ConfirmDialog encima).
  useEffect(() => {
    if (!open) return;
    closeRef.current?.focus();
    const onKey = (e) => e.key === "Escape" && onCloseRef.current?.();
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [open]);

  if (!open || !app) return null;

  const badge = getDepositBadge(app);
  const bookingCode = app.booking_code ? formatBookingCode(app.booking_code) : null;
  const manageUrl = app.booking_code
    ? manageBookingUrl(app.booking_code)
    : app.cancel_token
      ? `${window.location.origin}/cancel/${app.cancel_token}`
      : null;

  async function copyManageInfo() {
    const text = bookingCode
      ? `Código ${bookingCode}${manageUrl ? `\n${manageUrl}` : ""}`
      : manageUrl;
    if (!text) return;
    try {
      await navigator.clipboard.writeText(text);
      setCopiedCode(true);
      setTimeout(() => setCopiedCode(false), 1800);
    } catch {
      /* ignore */
    }
  }
  const statusIcon = getAppointmentStatusIcon(app);
  const StatusIcon = statusIcon.Icon;
  const hasPhone =
    Boolean(app.client_phone) && app.client_phone !== "Sin teléfono";
  const canRemind = hasPhone && Boolean(whatsappUrl(app.client_phone, "x"));
  const canEmail = Boolean(app.client_email);
  const emailSent = Boolean(app.email_reminder_sent_at);
  const needsRefund = badge.key === "refund";
  const isPaid = badge.key === "paid";
  const hasDeposit = badge.key !== "none";
  const markPaidLabel =
    badge.key === "transfer_reported" || app.deposit_method === "alias"
      ? "Confirmar transferencia"
      : "Marcar paga";
  const start = String(app.start_time).slice(0, 5);
  const end = String(app.end_time).slice(0, 5);

  return (
    <div
      className="fixed inset-0 z-[80] flex items-end justify-center bg-black/60 p-0 backdrop-blur-sm sm:items-center sm:p-4"
      onMouseDown={(e) => e.target === e.currentTarget && onClose?.()}
    >
      <section
        role="dialog"
        aria-modal="true"
        aria-labelledby="appt-detail-title"
        className="pop-in flex max-h-[min(92dvh,100%)] w-full max-w-md flex-col overflow-hidden rounded-t-3xl border border-line bg-surface shadow-2xl sm:rounded-3xl"
      >
        <header className="flex shrink-0 items-start justify-between gap-3 border-b border-line px-5 py-4">
          <div className="min-w-0">
            <p className="text-[11px] font-bold uppercase tracking-wider text-muted">
              Detalle del turno
            </p>
            <h2
              id="appt-detail-title"
              className="mt-0.5 flex items-center gap-2 truncate text-base font-extrabold text-fg"
            >
              <StatusIcon
                className={`h-5 w-5 shrink-0 ${statusIcon.cls}`}
                aria-label={statusIcon.label}
              />
              <span className="min-w-0 truncate">{app.client_name}</span>
            </h2>
            <p className="mt-1 text-xs text-muted">{formatLongDate(app.date)}</p>
            <p className={`mt-1 text-xs font-semibold ${statusIcon.cls}`}>
              {statusIcon.label}
            </p>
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

        <div className="min-h-0 flex-1 space-y-4 overflow-y-auto overscroll-contain px-5 py-5">
          <div className="grid grid-cols-2 gap-3">
            <div className="rounded-2xl border border-line bg-bg/60 px-3 py-3">
              <p className="flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-wide text-muted">
                <Clock3 className="h-3 w-3" aria-hidden />
                Horario
              </p>
              <p className="mt-1 text-sm font-extrabold tabular-nums text-fg">
                {start} – {end}
              </p>
            </div>
            <div className="rounded-2xl border border-line bg-bg/60 px-3 py-3">
              <p className="flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-wide text-muted">
                <MapPin className="h-3 w-3" aria-hidden />
                Puesto
              </p>
              <p className="mt-1 truncate text-sm font-extrabold text-fg">
                {stationName || "—"}
              </p>
            </div>
          </div>

          {(bookingCode || manageUrl) && (
            <div className="flex items-center justify-between gap-3 rounded-2xl border border-line bg-bg/60 px-3 py-3">
              <div className="min-w-0">
                <p className="text-[10px] font-bold uppercase tracking-wide text-muted">
                  Código de reserva
                </p>
                <p className="mt-0.5 font-mono text-sm font-extrabold tracking-wider text-fg">
                  {bookingCode || "—"}
                </p>
              </div>
              <button
                type="button"
                onClick={copyManageInfo}
                className="inline-flex shrink-0 items-center gap-1.5 rounded-xl border border-line px-2.5 py-2 text-[11px] font-bold text-fg hover:bg-surface"
              >
                <ClipboardCopy className="h-3.5 w-3.5" aria-hidden />
                {copiedCode ? "Copiado" : "Copiar"}
              </button>
            </div>
          )}

          {app.services?.name && (
            <p className="flex items-center gap-2 text-sm text-fg">
              <Scissors className="h-4 w-4 shrink-0 text-muted" aria-hidden />
              <span className="font-semibold">{app.services.name}</span>
            </p>
          )}

          {hasPhone ? (
            <p className="flex items-center gap-2 text-sm text-muted">
              <Phone className="h-4 w-4 shrink-0" aria-hidden />
              <span className="font-medium tabular-nums text-fg">{app.client_phone}</span>
            </p>
          ) : (
            <p className="flex items-center gap-2 text-sm text-muted">
              <UserRound className="h-4 w-4 shrink-0" aria-hidden />
              Sin teléfono
            </p>
          )}

          {app.client_email && (
            <p className="flex items-center gap-2 text-sm text-muted">
              <Mail className="h-4 w-4 shrink-0" aria-hidden />
              <span className="truncate font-medium text-fg">{app.client_email}</span>
            </p>
          )}

          {(badge.key === "transfer_reported" ||
            badge.key === "pending" ||
            badge.key === "paid") &&
            app.deposit_method === "alias" &&
            app.transfer_reference && (
              <div className="rounded-2xl border border-accent/30 bg-accent-soft/60 px-3.5 py-3">
                <p className="text-[10px] font-bold uppercase tracking-wide text-accent-text">
                  Referencia de transferencia
                </p>
                <p className="mt-1 break-all text-sm font-extrabold text-fg">
                  {app.transfer_reference}
                </p>
              </div>
            )}

          {clientFields.length > 0 &&
            clientFields
              .filter((f) => app.custom_fields && f.field_key in (app.custom_fields || {}))
              .map((f) => (
                <p key={f.field_key} className="text-sm text-muted">
                  <span className="font-semibold text-fg">{f.label}: </span>
                  {formatCustomFieldValue(f, app.custom_fields?.[f.field_key])}
                </p>
              ))}

          {clientFields.length === 0 &&
            app.custom_fields &&
            Object.keys(app.custom_fields).length > 0 &&
            Object.entries(app.custom_fields).map(([key, value]) => (
              <p key={key} className="text-sm text-muted">
                <span className="font-semibold text-fg">{key}: </span>
                {String(value)}
              </p>
            ))}

          <div className="flex items-center justify-between gap-2 rounded-2xl border border-line px-3 py-3">
            <span className="text-xs font-bold uppercase tracking-wider text-muted">
              Seña
            </span>
            <span
              className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[11px] font-bold ${badge.cls}`}
            >
              {isPaid ? <CircleCheck className="h-3 w-3" aria-hidden /> : null}
              {badge.label}
            </span>
          </div>
        </div>

        <footer className="shrink-0 space-y-2 border-t border-line px-5 py-4 pb-[max(1rem,env(safe-area-inset-bottom))]">
          <div className="flex flex-col gap-2">
            <button
              type="button"
              disabled={!canRemind}
              onClick={() => onRemind?.(app)}
              title={
                canRemind
                  ? app.reminder_sent
                    ? "Reenviar recordatorio por WhatsApp"
                    : "Enviar recordatorio por WhatsApp"
                  : "Este turno no tiene un teléfono válido"
              }
              className={`inline-flex min-h-10 w-full items-center justify-center gap-1.5 rounded-xl border px-3 py-2 text-xs font-bold transition disabled:opacity-40 ${
                app.reminder_sent
                  ? "border-ok/25 bg-ok-soft text-ok hover:border-ok/40"
                  : "border-line bg-bg text-fg hover:bg-ok-soft hover:text-ok"
              }`}
            >
              <MessageCircle className="h-4 w-4 shrink-0" aria-hidden />
              {app.reminder_sent
                ? "Reenviar recordatorio por WhatsApp"
                : "Enviar recordatorio por WhatsApp"}
            </button>

            {onEmailRemind && (
              <button
                type="button"
                disabled={!canEmail || emailSending}
                onClick={() => onEmailRemind(app)}
                title={
                  canEmail
                    ? emailSent
                      ? "Reenviar recordatorio por email"
                      : "Enviar recordatorio por email"
                    : "Este turno no tiene email"
                }
                className={`inline-flex min-h-10 w-full items-center justify-center gap-1.5 rounded-xl border px-3 py-2 text-xs font-bold transition disabled:opacity-40 ${
                  emailSent
                    ? "border-ok/25 bg-ok-soft text-ok hover:border-ok/40"
                    : "border-line bg-bg text-fg hover:border-accent/40 hover:bg-accent-soft hover:text-accent-text"
                }`}
              >
                <Mail className="h-4 w-4 shrink-0" aria-hidden />
                {emailSending
                  ? "Enviando…"
                  : emailSent
                    ? "Reenviar recordatorio por email"
                    : "Enviar recordatorio por email"}
              </button>
            )}
          </div>

          <div className="flex flex-wrap gap-2">
            {needsRefund && (
              <button
                type="button"
                onClick={() => onMarkRefund?.(app)}
                className="inline-flex min-h-10 flex-1 items-center justify-center gap-1.5 rounded-xl border border-bad/25 bg-bad-soft px-3 py-2 text-xs font-bold text-bad"
              >
                <RotateCcw className="h-4 w-4" aria-hidden />
                Seña devuelta
              </button>
            )}

            {!isPaid && hasDeposit && !needsRefund && (
              <button
                type="button"
                disabled={markingPaid}
                onClick={() => onMarkPaid?.(app)}
                className="inline-flex min-h-10 flex-1 items-center justify-center gap-1.5 rounded-xl border border-ok/25 bg-ok-soft px-3 py-2 text-xs font-bold text-ok disabled:opacity-50"
              >
                <Check className="h-4 w-4" aria-hidden />
                {markingPaid ? "Guardando…" : markPaidLabel}
              </button>
            )}
          </div>

          {onReschedule && (
            <button
              type="button"
              onClick={() => onReschedule(app)}
              className="inline-flex min-h-10 w-full items-center justify-center gap-1.5 rounded-xl border border-line bg-bg px-3 py-2 text-xs font-bold text-fg transition hover:border-accent/40 hover:bg-accent-soft hover:text-accent-text"
            >
              <CalendarClock className="h-4 w-4" aria-hidden />
              Reprogramar
            </button>
          )}

          <button
            type="button"
            onClick={() => onCancel?.(app)}
            className="inline-flex min-h-10 w-full items-center justify-center gap-1.5 rounded-xl border border-bad/30 bg-bad-soft/50 px-3 py-2 text-xs font-bold text-bad transition hover:bg-bad-soft"
          >
            <Trash2 className="h-4 w-4" aria-hidden />
            Cancelar turno
          </button>
        </footer>
      </section>
    </div>
  );
}
