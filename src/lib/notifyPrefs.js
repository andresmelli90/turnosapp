const KEY = "turnero_notify_prefs";

const DEFAULTS = {
  /** Avisos en pantalla (toast) al llegar un turno */
  toasts: true,
  /** Sonido de alerta */
  sound: true,
  /** Notificación del sistema cuando la pestaña está en segundo plano */
  browser: false,
};

export function loadNotifyPrefs() {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return { ...DEFAULTS };
    const parsed = JSON.parse(raw);
    return {
      toasts: parsed.toasts !== false,
      sound: parsed.sound !== false,
      browser: Boolean(parsed.browser),
    };
  } catch {
    return { ...DEFAULTS };
  }
}

export function saveNotifyPrefs(prefs) {
  const next = {
    toasts: prefs.toasts !== false,
    sound: prefs.sound !== false,
    browser: Boolean(prefs.browser),
  };
  try {
    localStorage.setItem(KEY, JSON.stringify(next));
  } catch {
    /* storage bloqueado */
  }
  return next;
}
