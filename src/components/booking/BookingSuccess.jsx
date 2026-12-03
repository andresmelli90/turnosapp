import { CalendarPlus, CheckCircle2, ClipboardCopy, Link2, MessageCircle } from "lucide-react";
import { useState } from "react";
import { Link } from "react-router-dom";
import { formatLongDate } from "../../lib/dates";
import { formatMoney, whatsappUrl } from "../../lib/format";
import { buildIcsDataUrl } from "../../lib/calendar";
import {
  formatBookingCode,
  manageBookingUrl,
  normalizeBookingCode,
} from "../../lib/bookingCode";

/** Pantalla de confirmación: resume el turno y ofrece los siguientes pasos útiles. */
export function BookingSuccess({
  booking,
  businessName,
  businessPhone,
  timeZone,
  onNewBooking,
  paidDeposit = 0,
}) {
  const [copied, setCopied] = useState(false);
  const start = String(booking.start_time).slice(0, 5);
  const end = String(booking.end_time).slice(0, 5);
  const code = booking.booking_code ? formatBookingCode(booking.booking_code) : null;
  const manageUrl = booking.booking_code
    ? manageBookingUrl(booking.booking_code)
    : booking.cancel_token
      ? `${window.location.origin}/cancel/${booking.cancel_token}`
      : null;

  const icsUrl = buildIcsDataUrl({
    title: `${booking.service_name} · ${businessName}`,
    date: booking.date,
    startTime: start,
    endTime: end,
    description: manageUrl
      ? `Turno en ${businessName}. Código ${code || ""}. Gestionar: ${manageUrl}`
      : `Turno en ${businessName}`,
    timeZone,
  });

  const waText = `Hola! ${booking.client_name ? `Soy ${booking.client_name}, c` : "C"}onfirmo mi turno de ${booking.service_name} el ${formatLongDate(booking.date)} a las ${start} hs${code ? ` (código ${code})` : ""}.`;
  const waLink = businessPhone ? whatsappUrl(businessPhone, waText) : null;

  async function copyCode() {
    if (!booking.booking_code) return;
    try {
      await navigator.clipboard.writeText(formatBookingCode(booking.booking_code));
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      /* ignore */
    }
  }

  return (
    <div className="pop-in space-y-5">
      <div className="space-y-2 text-center">
        <CheckCircle2 className="mx-auto h-14 w-14 text-ok" aria-hidden />
        <h2 className="text-xl font-bold text-fg">¡Turno confirmado!</h2>
        <p className="text-sm text-muted">Te esperamos en {businessName}.</p>
      </div>

      {code && (
        <div className="rounded-2xl border border-accent/25 bg-accent-soft/50 px-4 py-4 text-center">
          <p className="text-[10px] font-bold uppercase tracking-[0.14em] text-accent-text">
            Tu código de reserva
          </p>
          <p className="mt-1 font-mono text-2xl font-extrabold tracking-[0.18em] text-fg">
            {code}
          </p>
          <button
            type="button"
            onClick={copyCode}
            className="mt-2 inline-flex items-center gap-1.5 text-xs font-bold text-accent-text"
          >
            <ClipboardCopy className="h-3.5 w-3.5" aria-hidden />
            {copied ? "Copiado" : "Copiar código"}
          </button>
          <p className="mt-2 text-[11px] text-muted">
            Guardalo para cancelar o reprogramar en{" "}
            <span className="font-semibold text-fg">Gestionar reserva</span>.
          </p>
        </div>
      )}

      <dl className="divide-y divide-line rounded-2xl border border-line bg-surface text-sm">
        {[
          ["Servicio", booking.service_name],
          ["Día", formatLongDate(booking.date)],
          ["Horario", `${start} – ${end} hs`],
          booking.station_name ? ["Atiende", booking.station_name] : null,
          paidDeposit > 0 ? ["Seña abonada", formatMoney(paidDeposit)] : null,
        ]
          .filter(Boolean)
          .map(([k, v]) => (
            <div key={k} className="flex items-center justify-between gap-4 px-4 py-3">
              <dt className="text-muted">{k}</dt>
              <dd className="text-right font-semibold text-fg">{v}</dd>
            </div>
          ))}
      </dl>

      <div className="space-y-2">
        <a
          href={icsUrl}
          download="turno.ics"
          className="flex w-full items-center justify-center gap-2 rounded-2xl bg-accent px-4 py-3.5 text-sm font-bold text-accent-fg"
        >
          <CalendarPlus className="h-4 w-4" aria-hidden /> Agregar a mi calendario
        </a>
        {waLink && (
          <a
            href={waLink}
            target="_blank"
            rel="noopener noreferrer"
            className="flex w-full items-center justify-center gap-2 rounded-2xl border border-line bg-surface px-4 py-3.5 text-sm font-semibold text-fg"
          >
            <MessageCircle className="h-4 w-4 text-ok" aria-hidden /> Escribir al local
          </a>
        )}
        {manageUrl && (
          <Link
            to={
              booking.booking_code
                ? `/gestionar/${normalizeBookingCode(booking.booking_code)}`
                : `/cancel/${booking.cancel_token}`
            }
            className="flex w-full items-center justify-center gap-2 rounded-2xl border border-line bg-surface px-4 py-3 text-sm font-medium text-muted hover:text-fg"
          >
            <Link2 className="h-4 w-4" aria-hidden /> Gestionar / cancelar mi turno
          </Link>
        )}
        <button
          type="button"
          onClick={onNewBooking}
          className="w-full rounded-2xl px-4 py-3 text-sm font-medium text-muted hover:text-fg"
        >
          Reservar otro turno
        </button>
      </div>
    </div>
  );
}
