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

/**
 * Contenido del cuadro de turno según preferencias de calendario.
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
  const secondaryStyle = mutedSecondary
    ? undefined
    : { color: "color-mix(in srgb, currentColor 70%, transparent)" };
  const secondaryClass = mutedSecondary ? "text-muted" : "";

  if (layout === "inline") {
    const inlineBits = [time, client, service, phone].filter(Boolean);
    return (
      <p className={`flex items-start gap-1 truncate font-bold leading-tight ${primarySize}`}>
        {showIcons && (
          <StatusIcon
            className={`mt-px shrink-0 ${iconSize} ${status.cls}`}
            aria-label={status.label}
          />
        )}
        <span className="min-w-0 truncate">{inlineBits.join(" · ")}</span>
      </p>
    );
  }

  // En bloques bajos (p. ej. 30 min) el padding recorta la 2.ª línea:
  // el servicio va en la principal. Con más altura, en líneas aparte.
  const canStackExtras = height >= 48;
  const canShowPhoneLine = height >= 64;

  const primaryBits = [time, client].filter(Boolean);
  let primaryText = primaryBits.join(" ");
  let secondLine = "";
  let thirdLine = "";

  if (canStackExtras && service) {
    secondLine = service;
    if (canShowPhoneLine && phone) thirdLine = phone;
    else if (phone) secondLine = [service, phone].filter(Boolean).join(" · ");
  } else if (canStackExtras && phone) {
    secondLine = phone;
  } else {
    // Bloque chico: todo lo pedido en la línea principal
    primaryText = [primaryText, service, phone].filter(Boolean).join(" · ");
  }

  if (!primaryText) {
    primaryText = service || phone || "Turno";
    if (primaryText === service) secondLine = "";
  }

  return (
    <div className="min-w-0 overflow-hidden">
      <p className={`flex items-start gap-1 font-bold leading-tight ${primarySize}`}>
        {showIcons && (
          <StatusIcon
            className={`mt-px shrink-0 ${iconSize} ${status.cls}`}
            aria-label={status.label}
          />
        )}
        <span className="min-w-0 truncate">{primaryText}</span>
      </p>
      {secondLine ? (
        <p
          className={`mt-0.5 truncate font-medium leading-tight ${secondarySize} ${
            showIcons ? "pl-4" : ""
          } ${secondaryClass}`}
          style={secondaryStyle}
        >
          {secondLine}
        </p>
      ) : null}
      {thirdLine ? (
        <p
          className={`mt-0.5 truncate font-medium leading-tight ${secondarySize} ${
            showIcons ? "pl-4" : ""
          } ${secondaryClass}`}
          style={secondaryStyle}
        >
          {thirdLine}
        </p>
      ) : null}
    </div>
  );
}
