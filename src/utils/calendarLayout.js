import { timeToMinutes } from "../lib/dates";

/** Duración mínima visual (minutos) para que un turno corto se pueda leer. */
export const MIN_VISUAL_MINUTES = 28;

/**
 * Empaqueta turnos en columnas cuando se solapan en el tiempo *o*
 * cuando su bloque visual mínimo se pisaría (p.ej. 15:00–15:15 junto a 15:15–15:45).
 */
export function layoutTimedEvents(appointments) {
  if (!appointments?.length) return new Map();

  const items = appointments
    .map((app) => {
      const start = timeToMinutes(app.start_time);
      const realEnd = Math.max(timeToMinutes(app.end_time), start + 5);
      const visualEnd = Math.max(realEnd, start + MIN_VISUAL_MINUTES);
      return { id: app.id, start, realEnd, end: visualEnd, app };
    })
    .sort((a, b) => a.start - b.start || b.end - a.end);

  const colEnds = [];
  for (const item of items) {
    let col = colEnds.findIndex((end) => end <= item.start);
    if (col === -1) {
      col = colEnds.length;
      colEnds.push(item.end);
    } else {
      colEnds[col] = item.end;
    }
    item.col = col;
  }

  for (const item of items) {
    const overlapping = items.filter(
      (o) => o.start < item.end && o.end > item.start
    );
    item.cols = Math.max(1, ...overlapping.map((o) => o.col + 1));
  }

  let changed = true;
  while (changed) {
    changed = false;
    for (const item of items) {
      const overlapping = items.filter(
        (o) => o.start < item.end && o.end > item.start
      );
      const clusterCols = Math.max(...overlapping.map((o) => o.cols));
      for (const o of overlapping) {
        if (o.cols < clusterCols) {
          o.cols = clusterCols;
          changed = true;
        }
      }
    }
  }

  const map = new Map();
  for (const item of items) {
    map.set(item.id, {
      col: item.col,
      cols: item.cols,
      startMin: item.start,
      endMin: item.realEnd,
      visualEndMin: item.end,
    });
  }
  return map;
}

export function overlapStyle(layout, gapPx = 2) {
  if (!layout) return { left: gapPx, right: gapPx };
  const { col, cols } = layout;
  const widthPct = 100 / cols;
  const leftPct = col * widthPct;
  return {
    left: `calc(${leftPct}% + ${gapPx}px)`,
    width: `calc(${widthPct}% - ${gapPx * 2}px)`,
    right: "auto",
  };
}

/** Altura en px del bloque, con mínimo legible. */
export function eventBlockHeight(app, startMinAxis, rowH, slotMin) {
  const start = timeToMinutes(app.start_time);
  const end = timeToMinutes(app.end_time);
  const durationMin = Math.max(end - start, 5);
  const visualMin = Math.max(durationMin, MIN_VISUAL_MINUTES);
  const px = (visualMin / slotMin) * rowH - 4;
  return Math.max(rowH - 6, px);
}
