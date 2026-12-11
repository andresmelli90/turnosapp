import { useCallback, useEffect, useState } from "react";

/** Clave nueva: el default histórico era dark y quedó guardado en dashboard_theme_mode. */
const KEY = "niva_dashboard_theme";
const LEGACY_KEY = "dashboard_theme_mode";

function read() {
  try {
    const stored = localStorage.getItem(KEY);
    if (stored === "dark" || stored === "light") return stored;
    // Migrar solo si el usuario había elegido explícitamente light en la clave vieja.
    // El default anterior era dark, así que no heredamos "dark" legacy.
    if (localStorage.getItem(LEGACY_KEY) === "light") return "light";
  } catch {
    /* storage bloqueado */
  }
  return "light";
}

/**
 * Tema del panel admin. Default: light.
 * Oscuro solo si el usuario lo activa con el toggle.
 */
export function useTheme() {
  const [theme, setTheme] = useState(read);

  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    const meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.content = theme === "light" ? "#0d7377" : "#0c1a1f";
    try {
      localStorage.setItem(KEY, theme);
      localStorage.removeItem(LEGACY_KEY);
    } catch {
      /* storage bloqueado */
    }
  }, [theme]);

  useEffect(
    () => () => {
      delete document.documentElement.dataset.theme;
      const meta = document.querySelector('meta[name="theme-color"]');
      if (meta) meta.content = "#0d7377";
    },
    []
  );

  const toggle = useCallback(() => setTheme((t) => (t === "dark" ? "light" : "dark")), []);
  return { theme, toggle };
}
