// Utilidades de fecha/hora centralizadas (antes estaban duplicadas en 4 archivos).
// Todo se calcula en la zona horaria del COMERCIO, no la del dispositivo del cliente ni UTC.

export const DEFAULT_TIMEZONE = "America/Argentina/Buenos_Aires";

const pad = (n) => String(n).padStart(2, "0");

/** Fecha y hora "ahora" en la zona del comercio: { dateStr: 'YYYY-MM-DD', minutes: 0..1439 } */
export function nowInTimezone(timeZone = DEFAULT_TIMEZONE, nowMs = Date.now()) {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).formatToParts(new Date(nowMs));
  const get = (type) => parts.find((p) => p.type === type)?.value;
  return {
    dateStr: `${get("year")}-${get("month")}-${get("day")}`,
    minutes: Number(get("hour")) * 60 + Number(get("minute")),
  };
}

export function toISODate(dateObj) {
  return `${dateObj.getFullYear()}-${pad(dateObj.getMonth() + 1)}-${pad(dateObj.getDate())}`;
}

/** Parsea 'YYYY-MM-DD' como fecha LOCAL (new Date('YYYY-MM-DD') la interpreta en UTC y corre el día). */
export function parseISODate(isoDate) {
  const [y, m, d] = String(isoDate ?? "").split("-").map(Number);
  if (!y || !m || !d) return null;
  return new Date(y, m - 1, d);
}

export function shiftISODate(isoDate, deltaDays) {
  const dt = parseISODate(isoDate);
  if (!dt) return isoDate;
  dt.setDate(dt.getDate() + deltaDays);
  return toISODate(dt);
}

export function formatDisplayDate(isoDate) {
  const dt = parseISODate(isoDate);
  if (!dt) return isoDate ?? "";
  return `${pad(dt.getDate())}/${pad(dt.getMonth() + 1)}/${dt.getFullYear()}`;
}

export function formatLongDate(isoDate) {
  const dt = parseISODate(isoDate);
  if (!dt) return isoDate ?? "";
  const txt = dt.toLocaleDateString("es-AR", { weekday: "long", day: "numeric", month: "long" });
  return txt.charAt(0).toUpperCase() + txt.slice(1);
}

export function timeToMinutes(timeStr) {
  const [h, m] = String(timeStr ?? "").slice(0, 5).split(":").map(Number);
  return (h || 0) * 60 + (m || 0);
}

export function minutesToTime(total) {
  return `${pad(Math.floor(total / 60))}:${pad(total % 60)}`;
}

/** 'HH:MM[:SS]' + minutos → 'HH:MM:00' */
export function addMinutesToTime(startTime, minutesToAdd) {
  return `${minutesToTime(timeToMinutes(startTime) + minutesToAdd)}:00`;
}

/** Próximos N días a partir de "hoy" en la zona del comercio. */
export function getNextDays(count = 14, timeZone = DEFAULT_TIMEZONE) {
  const today = nowInTimezone(timeZone).dateStr;
  return Array.from({ length: count }, (_, i) => {
    const iso = shiftISODate(today, i);
    const dt = parseISODate(iso);
    return {
      iso,
      weekday: dt.toLocaleDateString("es-AR", { weekday: "short" }).replace(".", ""),
      day: dt.getDate(),
      month: dt.toLocaleDateString("es-AR", { month: "short" }).replace(".", ""),
      isToday: i === 0,
      isTomorrow: i === 1,
    };
  });
}

export function dayPart(timeStr) {
  const h = Math.floor(timeToMinutes(timeStr) / 60);
  if (h < 12) return "Mañana";
  if (h < 19) return "Tarde";
  return "Noche";
}

/** Lunes de la semana que contiene isoDate (semana laboral AR). */
export function startOfWeekMonday(isoDate) {
  const dt = parseISODate(isoDate);
  if (!dt) return isoDate;
  const day = dt.getDay(); // 0=dom … 6=sáb
  const delta = day === 0 ? -6 : 1 - day;
  dt.setDate(dt.getDate() + delta);
  return toISODate(dt);
}

/** 7 días lun–dom a partir de cualquier fecha de esa semana. */
export function getWeekDays(isoDate) {
  const start = startOfWeekMonday(isoDate);
  return Array.from({ length: 7 }, (_, i) => {
    const iso = shiftISODate(start, i);
    const dt = parseISODate(iso);
    return {
      iso,
      weekday: dt
        .toLocaleDateString("es-AR", { weekday: "short" })
        .replace(".", ""),
      day: dt.getDate(),
      month: dt.toLocaleDateString("es-AR", { month: "short" }).replace(".", ""),
    };
  });
}

/** Rango visible de un mes (incluye días de bordes para completar semanas lun–dom). */
export function getMonthGrid(isoDate) {
  const dt = parseISODate(isoDate);
  if (!dt) return { year: 0, month: 0, days: [] };
  const year = dt.getFullYear();
  const month = dt.getMonth();
  const first = new Date(year, month, 1);
  const firstIso = toISODate(first);
  const gridStart = startOfWeekMonday(firstIso);
  const last = new Date(year, month + 1, 0);
  const lastIso = toISODate(last);
  // Extender hasta domingo de la última semana
  const lastDay = parseISODate(lastIso);
  const dow = lastDay.getDay();
  const endDelta = dow === 0 ? 0 : 7 - dow;
  const gridEnd = shiftISODate(lastIso, endDelta);
  const days = [];
  let cur = gridStart;
  while (cur <= gridEnd) {
    const d = parseISODate(cur);
    days.push({
      iso: cur,
      day: d.getDate(),
      inMonth: d.getMonth() === month,
    });
    cur = shiftISODate(cur, 1);
  }
  return { year, month, monthLabel: first.toLocaleDateString("es-AR", { month: "long", year: "numeric" }), days };
}

export function startOfMonth(isoDate) {
  const dt = parseISODate(isoDate);
  if (!dt) return isoDate;
  return toISODate(new Date(dt.getFullYear(), dt.getMonth(), 1));
}

export function shiftMonth(isoDate, deltaMonths) {
  const dt = parseISODate(isoDate);
  if (!dt) return isoDate;
  dt.setMonth(dt.getMonth() + deltaMonths);
  return toISODate(new Date(dt.getFullYear(), dt.getMonth(), 1));
}
