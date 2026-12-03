import { DEFAULT_TIMEZONE, nowInTimezone, parseISODate, timeToMinutes, minutesToTime } from "../lib/dates";

export { timeToMinutes, minutesToTime };

/** Anticipación mínima para reservar el mismo día (minutos). */
export const MIN_LEAD_MINUTES = 15;

function overlaps(startA, endA, startB, endB) {
  return startA < endB && endA > startB;
}

/** Un turno bloquea el horario salvo que esté cancelado o sea una seña vencida. */
function isBlocking(appt, nowMs) {
  if (!appt || appt.status === "cancelled") return false;
  if (appt.status === "pending_payment" && appt.expires_at) {
    // Cliente ya avisó transferencia: el local confirma; el slot sigue ocupado.
    if (appt.transfer_reported_at) return true;
    const expiresMs = Date.parse(appt.expires_at);
    if (!Number.isNaN(expiresMs) && expiresMs <= nowMs) return false;
  }
  return true;
}

/**
 * Horarios de un puesto para un día.
 * Si el puesto tiene cualquier horario propio, usa solo esos (días sin fila = cerrado).
 * Si no tiene ninguno, hereda el horario general del local.
 */
export function schedulesForStation(schedules, stationId, dayOfWeek) {
  const hasCustom = schedules.some((s) => s.station_id === stationId);
  if (hasCustom) {
    return schedules.filter(
      (s) => s.day_of_week === dayOfWeek && s.station_id === stationId
    );
  }
  return schedules.filter(
    (s) => s.day_of_week === dayOfWeek && s.station_id === null
  );
}

/** Intervalos abiertos fusionados [{ start, end }] en minutos para un puesto/día. */
export function getStationOpenIntervals(schedules, stationId, dayOfWeek) {
  const raw = schedulesForStation(schedules, stationId, dayOfWeek)
    .map((s) => ({
      start: timeToMinutes(s.start_time),
      end: timeToMinutes(s.end_time),
    }))
    .filter((i) => Number.isFinite(i.start) && Number.isFinite(i.end) && i.end > i.start)
    .sort((a, b) => a.start - b.start);

  const merged = [];
  for (const interval of raw) {
    const last = merged[merged.length - 1];
    if (last && interval.start <= last.end) {
      last.end = Math.max(last.end, interval.end);
    } else {
      merged.push({ ...interval });
    }
  }
  return merged;
}

/** Bloqueos que afectan un puesto en una fecha. */
export function blocksForStationDate(blocks, dateStr, stationId) {
  if (!dateStr || !blocks?.length) return [];
  return blocks.filter(
    (b) =>
      dateStr >= b.start_date &&
      dateStr <= b.end_date &&
      (b.station_id == null || b.station_id === stationId)
  );
}

/** Intervalos bloqueados en minutos para un puesto/fecha. */
export function blockIntervalsForDate(
  blocks,
  dateStr,
  stationId,
  rangeStart = 0,
  rangeEnd = 24 * 60
) {
  const list = [];
  for (const b of blocksForStationDate(blocks, dateStr, stationId)) {
    const allDay = b.start_time == null || b.end_time == null;
    const start = allDay ? rangeStart : timeToMinutes(b.start_time);
    const end = allDay ? rangeEnd : timeToMinutes(b.end_time);
    if (!(end > start)) continue;
    const clippedStart = Math.max(start, rangeStart);
    const clippedEnd = Math.min(end, rangeEnd);
    if (clippedEnd > clippedStart) {
      list.push({
        start: clippedStart,
        end: clippedEnd,
        title: b.title || "Cerrado",
        id: b.id,
      });
    }
  }
  return list.sort((a, b) => a.start - b.start);
}

/** Resta intervalos bloqueados de los abiertos. */
export function subtractIntervals(openIntervals, blockedIntervals) {
  let result = (openIntervals ?? []).map((o) => ({ start: o.start, end: o.end }));
  for (const block of blockedIntervals ?? []) {
    const next = [];
    for (const open of result) {
      if (!overlaps(open.start, open.end, block.start, block.end)) {
        next.push(open);
        continue;
      }
      if (block.start > open.start) {
        next.push({ start: open.start, end: Math.min(block.start, open.end) });
      }
      if (block.end < open.end) {
        next.push({ start: Math.max(block.end, open.start), end: open.end });
      }
    }
    result = next.filter((i) => i.end > i.start);
  }
  return result;
}

/** Horario efectivo = semanal menos feriados/bloqueos del día. */
export function getEffectiveOpenIntervals(
  schedules,
  blocks,
  stationId,
  dayOfWeek,
  dateStr
) {
  const open = getStationOpenIntervals(schedules, stationId, dayOfWeek);
  if (!open.length) return [];
  const rangeStart = open[0].start;
  const rangeEnd = open[open.length - 1].end;
  const blocked = blockIntervalsForDate(blocks, dateStr, stationId, rangeStart, rangeEnd);
  return subtractIntervals(open, blocked);
}

/** Franjas cerradas dentro de [rangeStart, rangeEnd] (minutos). */
export function getClosedRangesWithin(openIntervals, rangeStart, rangeEnd) {
  if (!(rangeEnd > rangeStart)) return [];
  if (!openIntervals?.length) return [{ start: rangeStart, end: rangeEnd }];

  const closed = [];
  let cursor = rangeStart;
  for (const open of openIntervals) {
    const start = Math.max(open.start, rangeStart);
    const end = Math.min(open.end, rangeEnd);
    if (end <= start) continue;
    if (start > cursor) closed.push({ start: cursor, end: start });
    cursor = Math.max(cursor, end);
  }
  if (cursor < rangeEnd) closed.push({ start: cursor, end: rangeEnd });
  return closed;
}

export function isMinuteWithinOpenIntervals(openIntervals, minute) {
  return (openIntervals ?? []).some((o) => minute >= o.start && minute < o.end);
}

/** Índice de turnos por fecha+estación: evita filtrar toda la lista por cada slot. */
export function indexAppointments(
  appointments,
  nowMs = Date.now(),
  excludeAppointmentId = null
) {
  const map = new Map();
  for (const a of appointments) {
    if (excludeAppointmentId && a.id === excludeAppointmentId) continue;
    if (!isBlocking(a, nowMs)) continue;
    const key = `${a.date}|${a.station_id}`;
    if (!map.has(key)) map.set(key, []);
    map.get(key).push({ start: timeToMinutes(a.start_time), end: timeToMinutes(a.end_time) });
  }
  return map;
}

export function getAvailableSlots({
  dateStr,
  durationMinutes,
  stations = [],
  schedules = [],
  blocks = [],
  appointments = [],
  appointmentIndex = null,
  selectedStationId = null,
  excludeAppointmentId = null,
  stepMinutes = 15,
  timeZone = DEFAULT_TIMEZONE,
}) {
  if (!dateStr || !durationMinutes) return [];

  const date = parseISODate(dateStr);
  if (!date) return [];
  const dayOfWeek = date.getDay();

  const active = stations.filter((s) => s.is_active !== false);
  const candidates = selectedStationId ? active.filter((s) => s.id === selectedStationId) : active;
  if (candidates.length === 0) return [];

  const nowMs = Date.now();
  const now = nowInTimezone(timeZone, nowMs);
  const isToday = dateStr === now.dateStr;
  if (dateStr < now.dateStr) return [];

  const index =
    appointmentIndex ??
    indexAppointments(appointments, nowMs, excludeAppointmentId);
  const result = new Set();

  for (const station of candidates) {
    const busy = index.get(`${dateStr}|${station.id}`) ?? [];
    const openIntervals = getEffectiveOpenIntervals(
      schedules,
      blocks,
      station.id,
      dayOfWeek,
      dateStr
    );

    for (const interval of openIntervals) {
      for (
        let start = interval.start;
        start + durationMinutes <= interval.end;
        start += stepMinutes
      ) {
        if (isToday && start < now.minutes + MIN_LEAD_MINUTES) continue;
        const end = start + durationMinutes;
        if (!busy.some((b) => overlaps(start, end, b.start, b.end))) {
          result.add(minutesToTime(start));
        }
      }
    }
  }

  return Array.from(result).sort();
}

/** Primer día (dentro de `days`) con al menos un horario libre. */
export function findFirstAvailableDay({ days, ...params }) {
  const index = params.appointmentIndex ?? indexAppointments(params.appointments ?? []);
  for (const day of days) {
    const slots = getAvailableSlots({ ...params, appointmentIndex: index, dateStr: day.iso });
    if (slots.length > 0) return { day, slots };
  }
  return null;
}
