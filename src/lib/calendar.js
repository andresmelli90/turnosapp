import { parseISODate } from "./dates";

const pad = (n) => String(n).padStart(2, "0");

function icsLocal(isoDate, time) {
  const d = parseISODate(isoDate);
  const [h, m] = String(time).slice(0, 5).split(":");
  return `${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}T${h}${m}00`;
}

/** Genera un archivo .ics (Google/Apple/Outlook Calendar) para "Agregar al calendario". */
export function buildIcsDataUrl({ title, date, startTime, endTime, location = "", description = "", timeZone }) {
  const lines = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//NivaTurnos//ES",
    "BEGIN:VEVENT",
    `UID:${date}-${startTime}-${Math.random().toString(36).slice(2)}@turnero`,
    `DTSTAMP:${new Date().toISOString().replace(/[-:]/g, "").split(".")[0]}Z`,
    `DTSTART;TZID=${timeZone}:${icsLocal(date, startTime)}`,
    `DTEND;TZID=${timeZone}:${icsLocal(date, endTime)}`,
    `SUMMARY:${title}`,
    location ? `LOCATION:${location}` : null,
    description ? `DESCRIPTION:${description}` : null,
    "BEGIN:VALARM",
    "TRIGGER:-PT2H",
    "ACTION:DISPLAY",
    "DESCRIPTION:Recordatorio de turno",
    "END:VALARM",
    "END:VEVENT",
    "END:VCALENDAR",
  ].filter(Boolean);
  return `data:text/calendar;charset=utf-8,${encodeURIComponent(lines.join("\r\n"))}`;
}
