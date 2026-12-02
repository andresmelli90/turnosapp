import { useLayoutEffect } from "react";

/**
 * La reserva pública siempre usa tema claro.
 * Al volver de Mercado Pago (Custom Tab / WebView) el navegador a veces reporta
 * prefers-color-scheme: dark y la UI cambiaba de aspecto; data-theme="light"
 * anula ese media query (ver index.css).
 */
export function usePublicLightTheme() {
  useLayoutEffect(() => {
    const root = document.documentElement;
    const prev = root.dataset.theme;
    root.dataset.theme = "light";

    const meta = document.querySelector('meta[name="theme-color"]');
    const prevMeta = meta?.content;
    if (meta) meta.content = "#f6f6f4";

    return () => {
      if (prev) root.dataset.theme = prev;
      else delete root.dataset.theme;
      if (meta) meta.content = prevMeta || "#f6f6f4";
    };
  }, []);
}
