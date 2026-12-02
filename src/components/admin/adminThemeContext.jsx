import { createContext, useContext } from "react";

const ThemeCtx = createContext({ theme: "dark", toggle: () => {} });

export function AdminThemeProvider({ value, children }) {
  return <ThemeCtx.Provider value={value}>{children}</ThemeCtx.Provider>;
}

export function useAdminTheme() {
  return useContext(ThemeCtx);
}
