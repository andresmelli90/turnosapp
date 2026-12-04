const KEY = "turnero_calendar_prefs";

export const NOW_LINE_COLORS = [
  { id: "red", label: "Rojo", value: "#ef4444" },
  { id: "amber", label: "Ámbar", value: "#f59e0b" },
  { id: "blue", label: "Azul", value: "#3b82f6" },
  { id: "green", label: "Verde", value: "#10b981" },
  { id: "violet", label: "Violeta", value: "#8b5cf6" },
];

export const EVENT_TIME_MODES = [
  { id: "start", label: "Solo inicio" },
  { id: "range", label: "Inicio–fin" },
];

export const EVENT_LAYOUTS = [
  { id: "stacked", label: "En líneas" },
  { id: "inline", label: "En una línea" },
];

export const EVENT_FONT_SIZES = [
  { id: "sm", label: "Chico" },
  { id: "md", label: "Mediano" },
];

/** Valores por defecto (tema claro del producto). */
export const CALENDAR_DEFAULTS = {
  showNowLine: true,
  nowLineColor: "#ef4444",
  showStatusIcons: true,
  showClosedRanges: true,
  /** Colores de superficie */
  bgColor: "#ffffff",
  gridBgColor: "#ffffff",
  headerBgColor: "#f6f6f4",
  /** Textos */
  textColor: "#18181b",
  mutedTextColor: "#5f5f68",
  headerTextColor: "#18181b",
  /** Grilla */
  gridLineColor: "#e2e0d9",
  /** Bloques de turno */
  useStationColors: true,
  eventBgColor: "#fef3c7",
  eventTextColor: "#18181b",
  eventBorderColor: "#fbbf24",
  /** Contenido del cuadro */
  showEventTime: true,
  eventTimeMode: "start",
  showEventClient: true,
  showEventService: true,
  showEventPhone: false,
  eventLayout: "stacked",
  eventFontSize: "sm",
};

function normalizeColor(raw, fallback) {
  const value = String(raw ?? "").trim();
  if (/^#[0-9a-fA-F]{6}$/.test(value)) return value.toLowerCase();
  const preset = NOW_LINE_COLORS.find((c) => c.id === value || c.value === value);
  return preset?.value ?? fallback;
}

function normalizeEnum(raw, allowed, fallback) {
  return allowed.includes(raw) ? raw : fallback;
}

function normalizePrefs(raw) {
  const d = CALENDAR_DEFAULTS;
  const parsed = raw && typeof raw === "object" ? raw : {};
  return {
    showNowLine: parsed.showNowLine !== false,
    nowLineColor: normalizeColor(parsed.nowLineColor, d.nowLineColor),
    showStatusIcons: parsed.showStatusIcons !== false,
    showClosedRanges: parsed.showClosedRanges !== false,
    bgColor: normalizeColor(parsed.bgColor, d.bgColor),
    gridBgColor: normalizeColor(parsed.gridBgColor, d.gridBgColor),
    headerBgColor: normalizeColor(parsed.headerBgColor, d.headerBgColor),
    textColor: normalizeColor(parsed.textColor, d.textColor),
    mutedTextColor: normalizeColor(parsed.mutedTextColor, d.mutedTextColor),
    headerTextColor: normalizeColor(
      parsed.headerTextColor ?? parsed.textColor,
      d.headerTextColor
    ),
    gridLineColor: normalizeColor(parsed.gridLineColor, d.gridLineColor),
    useStationColors: parsed.useStationColors !== false,
    eventBgColor: normalizeColor(parsed.eventBgColor, d.eventBgColor),
    eventTextColor: normalizeColor(parsed.eventTextColor, d.eventTextColor),
    eventBorderColor: normalizeColor(parsed.eventBorderColor, d.eventBorderColor),
    showEventTime: parsed.showEventTime !== false,
    eventTimeMode: normalizeEnum(parsed.eventTimeMode, ["start", "range"], d.eventTimeMode),
    showEventClient: parsed.showEventClient !== false,
    showEventService: parsed.showEventService !== false,
    showEventPhone: parsed.showEventPhone === true,
    eventLayout: normalizeEnum(parsed.eventLayout, ["stacked", "inline"], d.eventLayout),
    eventFontSize: normalizeEnum(parsed.eventFontSize, ["sm", "md"], d.eventFontSize),
  };
}

export function getDefaultCalendarPrefs() {
  return { ...CALENDAR_DEFAULTS };
}

export function loadCalendarPrefs() {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return getDefaultCalendarPrefs();
    return normalizePrefs(JSON.parse(raw));
  } catch {
    return getDefaultCalendarPrefs();
  }
}

export function saveCalendarPrefs(prefs) {
  const next = normalizePrefs(prefs);
  try {
    localStorage.setItem(KEY, JSON.stringify(next));
  } catch {
    /* storage bloqueado */
  }
  return next;
}

export function resetCalendarPrefs() {
  try {
    localStorage.removeItem(KEY);
  } catch {
    /* noop */
  }
  return getDefaultCalendarPrefs();
}

/** CSS variables para pintar el calendario. */
export function calendarThemeStyle(prefs) {
  const p = prefs || CALENDAR_DEFAULTS;
  return {
    "--cal-bg": p.bgColor || CALENDAR_DEFAULTS.bgColor,
    "--cal-grid-bg": p.gridBgColor || CALENDAR_DEFAULTS.gridBgColor,
    "--cal-header-bg": p.headerBgColor || CALENDAR_DEFAULTS.headerBgColor,
    "--cal-header-text": p.headerTextColor || CALENDAR_DEFAULTS.headerTextColor,
    "--cal-text": p.textColor || CALENDAR_DEFAULTS.textColor,
    "--cal-muted": p.mutedTextColor || CALENDAR_DEFAULTS.mutedTextColor,
    "--cal-line": p.gridLineColor || CALENDAR_DEFAULTS.gridLineColor,
    "--cal-event-bg": p.eventBgColor || CALENDAR_DEFAULTS.eventBgColor,
    "--cal-event-text": p.eventTextColor || CALENDAR_DEFAULTS.eventTextColor,
    "--cal-event-border": p.eventBorderColor || CALENDAR_DEFAULTS.eventBorderColor,
    "--cal-now": p.nowLineColor || CALENDAR_DEFAULTS.nowLineColor,
  };
}
