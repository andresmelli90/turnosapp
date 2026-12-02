import { CalendarPlus, CheckCircle2, MessageCircle, Link2 } from "lucide-react";
import { formatLongDate } from "../../lib/dates";
import { formatMoney, whatsappUrl } from "../../lib/format";
import { buildIcsDataUrl } from "../../lib/calendar";

/** Pantalla de confirmación: resume el turno y ofrece los siguientes pasos útiles. */
export function BookingSuccess({
  booking,
  businessName,
  businessPhone,
  timeZone,
  onNewBooking,
  paidDeposit = 0,
}) {
  const start = String(booking.start_time).slice(0, 5);
  const end = String(booking.end_time).slice(0, 5);
  const cancelUrl = booking.cancel_token
    ? `${window.location.origin}/cancel/${booking.cancel_token}`
    : null;

  const icsUrl = buildIcsDataUrl({
    title: `${booking.service_name} · ${businessName}`,
    date: booking.date,
    startTime: start,
    endTime: end,
    description: cancelUrl
      ? `Turno en ${businessName}. Cancelar: ${cancelUrl}`
      : `Turno en ${businessName}`,
    timeZone,
  });

  const waText = `Hola! ${booking.client_name ? `Soy ${booking.client_name}, c` : "C"}onfirmo mi turno de ${booking.service_name} el ${formatLongDate(booking.date)} a las ${start} hs.`;
  const waLink = businessPhone ? whatsappUrl(businessPhone, waText) : null;

  return (
    <div className="pop-in space-y-5">
      <div className="space-y-2 text-center">
        <CheckCircle2 className="mx-auto h-14 w-14 text-ok" aria-hidden />
        <h2 className="text-xl font-bold text-fg">¡Turno confirmado!</h2>
        <p className="text-sm text-muted">Te esperamos en {businessName}.</p>
      </div>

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
        {cancelUrl && (
          <a
            href={cancelUrl}
            className="flex w-full items-center justify-center gap-2 rounded-2xl border border-line bg-surface px-4 py-3 text-sm font-medium text-muted hover:text-fg"
          >
            <Link2 className="h-4 w-4" aria-hidden /> Guardá este enlace para cancelar
          </a>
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
