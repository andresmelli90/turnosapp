import { Outlet } from "react-router-dom";
import { useTheme } from "../../hooks/useTheme";
import { AdminThemeProvider } from "./adminThemeContext";

/** Layout compartido de /admin/*: aplica el tema una sola vez entre dashboard, settings, etc. */
export function AdminLayout() {
  const themeApi = useTheme();
  return (
    <AdminThemeProvider value={themeApi}>
      <Outlet />
    </AdminThemeProvider>
  );
}
