import { useCallback, useEffect, useState } from "react";

const KEY = "dashboard_theme_mode";

function read() {
  try {
    return localStorage.getItem(KEY) === "light" ? "light" : "dark";
  } catch {
    return "dark";
  }
}

/**
 * Tema del panel admin. Aplica data-theme en <html>.
 * Montar solo en AdminLayout para que persista entre /admin y /admin/settings.
 * Al desmontar (salir del admin) se quita data-theme para que la página pública siga el sistema.
 */
export function useTheme() {
  const [theme, setTheme] = useState(read);

  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    const meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.content = theme === "light" ? "#f6f6f4" : "#09090b";
    try {
      localStorage.setItem(KEY, theme);
    } catch {
      /* storage bloqueado */
    }
  }, [theme]);

  useEffect(
    () => () => {
      delete document.documentElement.dataset.theme;
      const meta = document.querySelector('meta[name="theme-color"]');
      // Al salir del admin no dejar el chrome del browser en color oscuro
      if (meta) meta.content = "#f6f6f4";
    },
    []
  );

  const toggle = useCallback(() => setTheme((t) => (t === "dark" ? "light" : "dark")), []);
  return { theme, toggle };
}
