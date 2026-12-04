const HISTORY_PREFIX = "turnero_notify_history_";
const PANEL_KEY = "turnero_notify_panel_open";
const MAX_ITEMS = 50;

function historyKey(tenantId) {
  return `${HISTORY_PREFIX}${tenantId || "unknown"}`;
}

function normalizeItem(raw) {
  if (!raw || typeof raw !== "object") return null;
  const id = String(raw.id || "");
  const message = String(raw.message || "").trim();
  if (!id || !message) return null;
  return {
    id,
    at: Number(raw.at) || Date.now(),
    type: String(raw.type || "created"),
    appointmentId: raw.appointmentId ? String(raw.appointmentId) : null,
    title: String(raw.title || "Aviso"),
    message,
    read: Boolean(raw.read),
  };
}

export function loadNotifyHistory(tenantId) {
  if (!tenantId) return [];
  try {
    const raw = localStorage.getItem(historyKey(tenantId));
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.map(normalizeItem).filter(Boolean).slice(0, MAX_ITEMS);
  } catch {
    return [];
  }
}

function saveNotifyHistory(tenantId, items) {
  if (!tenantId) return items;
  const next = items.slice(0, MAX_ITEMS);
  try {
    localStorage.setItem(historyKey(tenantId), JSON.stringify(next));
  } catch {
    /* storage bloqueado */
  }
  return next;
}

export function appendNotifyHistory(tenantId, entry) {
  const item = normalizeItem({
    id: entry?.id || `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
    at: entry?.at || Date.now(),
    type: entry?.type || "created",
    appointmentId: entry?.appointmentId || null,
    title: entry?.title || "Aviso",
    message: entry?.message || "",
    read: false,
  });
  if (!item) return loadNotifyHistory(tenantId);

  const prev = loadNotifyHistory(tenantId).filter((x) => x.id !== item.id);
  return saveNotifyHistory(tenantId, [item, ...prev]);
}

export function markAllNotifyHistoryRead(tenantId) {
  const next = loadNotifyHistory(tenantId).map((item) =>
    item.read ? item : { ...item, read: true }
  );
  return saveNotifyHistory(tenantId, next);
}

export function clearNotifyHistory(tenantId) {
  return saveNotifyHistory(tenantId, []);
}

export function unreadNotifyCount(items) {
  if (!Array.isArray(items)) return 0;
  return items.reduce((n, item) => n + (item.read ? 0 : 1), 0);
}

export function loadNotifyPanelOpen() {
  try {
    const raw = localStorage.getItem(PANEL_KEY);
    if (raw === null) return false;
    return raw === "1" || raw === "true";
  } catch {
    return false;
  }
}

export function saveNotifyPanelOpen(open) {
  const next = Boolean(open);
  try {
    localStorage.setItem(PANEL_KEY, next ? "1" : "0");
  } catch {
    /* storage bloqueado */
  }
  return next;
}
