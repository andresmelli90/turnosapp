import { getAppointmentStatusIcon } from "./depositBadge";

function timeLabel(app, mode) {
  const start = String(app?.start_time || "").slice(0, 5);
  if (!start) return "";
  if (mode !== "range") return start;
  const end = String(app?.end_time || "").slice(0, 5);
  return end ? `${start}–${end}` : start;
}

/** Título completo para tooltip / accesibilidad. */
export function appointmentEventTitle(app, prefs) {
  const status = getAppointmentStatusIcon(app);
  const parts = [
    app?.client_name,
    timeLabel(app, "range"),
    app?.services?.name,
    prefs?.showEventPhone && app?.client_phone ? app.client_phone : null,
    status.label,
  ].filter(Boolean);
  return parts.join(" · ");
}

function MetaSpan({ children, mutedSecondary }) {
  return (
    <span
      className={`font-medium ${mutedSecondary ? "text-muted" : ""}`}
      style={
        mutedSecondary
          ? undefined
          : { color: "color-mix(in srgb, currentColor 68%, transparent)" }
      }
    >
      {children}
    </span>
  );
}

/**
 * Contenido del cuadro de turno según preferencias de calendario.
 * Jerarquía: cliente (negrita) → hora / servicio (más suave).
 */
export function CalendarEventContent({
  appointment,
  prefs,
  height = 40,
  mutedSecondary = false,
}) {
  const showIcons = prefs?.showStatusIcons !== false;
  let showTime = prefs?.showEventTime !== false;
  let showClient = prefs?.showEventClient !== false;
  let showService = prefs?.showEventService !== false;
  const showPhone = prefs?.showEventPhone === true;
  const timeMode = prefs?.eventTimeMode === "range" ? "range" : "start";
  const layout = prefs?.eventLayout === "inline" ? "inline" : "stacked";
  const fontSize = prefs?.eventFontSize === "md" ? "md" : "sm";

  if (!showTime && !showClient && !showService && !showPhone) {
    showClient = true;
  }

  const status = getAppointmentStatusIcon(appointment);
  const StatusIcon = status.Icon;
  const time = showTime ? timeLabel(appointment, timeMode) : "";
  const client = showClient ? appointment?.client_name || "" : "";
  const service = showService ? appointment?.services?.name || "" : "";
  const phone = showPhone ? appointment?.client_phone || "" : "";

  const primarySize = fontSize === "md" ? "text-xs" : "text-[11px]";
  const secondarySize = fontSize === "md" ? "text-[11px]" : "text-[10px]";
  const iconSize = fontSize === "md" ? "h-3.5 w-3.5" : "h-3 w-3";
  const iconPad = showIcons ? "pl-4" : "";

  const iconEl = showIcons ? (
    <StatusIcon
      className={`mt-px shrink-0 ${iconSize} ${status.cls}`}
      aria-label={status.label}
    />
  ) : null;

  const primary = client || service || phone || time || "Turno";
  const metaParts = [time, service, phone].filter(
    (part) => part && part !== primary
  );

  const primaryWithMeta = (
    <span className="min-w-0 truncate">
      <span className="font-bold">{primary}</span>
      {metaParts.length > 0 && (
        <MetaSpan mutedSecondary={mutedSecondary}>
          {" · "}
          {metaParts.join(" · ")}
        </MetaSpan>
      )}
    </span>
  );

  if (layout === "inline") {
    return (
      <p className={`flex items-start gap-1 leading-tight ${primarySize}`}>
        {iconEl}
        {primaryWithMeta}
      </p>
    );
  }

  // ~40px (turno 30 min) alcanza para cliente arriba y hora/servicio abajo.
  const canStackExtras = height >= 36;
  const canShowPhoneLine = height >= 56;

  if (!canStackExtras) {
    return (
      <p className={`flex items-start gap-1 leading-tight ${primarySize}`}>
        {iconEl}
        {primaryWithMeta}
      </p>
    );
  }

  let secondLine = [time, service].filter(Boolean).join(" · ");
  let thirdLine = "";
  if (phone) {
    if (canShowPhoneLine) thirdLine = phone;
    else secondLine = [secondLine, phone].filter(Boolean).join(" · ");
  }

  // Si el primario ya es el servicio (sin cliente), no lo repitas.
  if (!client && primary === service) {
    secondLine = [time, phone].filter(Boolean).join(" · ");
    thirdLine = "";
  } else if (!client && primary === phone) {
    secondLine = [time, service].filter(Boolean).join(" · ");
    thirdLine = "";
  } else if (!client && primary === time) {
    secondLine = [service, phone].filter(Boolean).join(" · ");
    thirdLine = "";
  }

  return (
    <div className="min-w-0 overflow-hidden">
      <p className={`flex items-start gap-1 leading-tight ${primarySize}`}>
        {iconEl}
        <span className="min-w-0 truncate font-bold">{primary}</span>
      </p>
      {secondLine ? (
        <p className={`mt-0.5 truncate leading-tight ${secondarySize} ${iconPad}`}>
          <MetaSpan mutedSecondary={mutedSecondary}>{secondLine}</MetaSpan>
        </p>
      ) : null}
      {thirdLine ? (
        <p className={`mt-0.5 truncate leading-tight ${secondarySize} ${iconPad}`}>
          <MetaSpan mutedSecondary={mutedSecondary}>{thirdLine}</MetaSpan>
        </p>
      ) : null}
    </div>
  );
}
