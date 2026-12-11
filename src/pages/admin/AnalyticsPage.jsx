import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { ArrowLeft, BarChart3 } from "lucide-react";
import { supabase } from "../../lib/supabase";
import { formatMoney } from "../../lib/format";
import { formatDisplayDate } from "../../lib/dates";
import { Spinner } from "../../components/ui/Skeleton";
import { useAdminTheme } from "../../components/admin/adminThemeContext";

export function AnalyticsPage() {
  const { theme, toggle } = useAdminTheme();
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [data, setData] = useState(null);
  const [days, setDays] = useState(30);

  useEffect(() => {
    let active = true;
    (async () => {
      setLoading(true);
      setError(null);
      const { data: rows, error: rpcErr } = await supabase.rpc("get_tenant_analytics", {
        p_days: days,
      });
      if (!active) return;
      if (rpcErr) {
        setError(rpcErr.message || "No se pudieron cargar las métricas.");
        setLoading(false);
        return;
      }
      setData(rows);
      setLoading(false);
    })();
    return () => {
      active = false;
    };
  }, [days]);

  const maxDay = Math.max(1, ...(data?.by_day ?? []).map((d) => Number(d.total) || 0));

  return (
    <div className="safe-bottom min-h-screen bg-bg text-fg">
      <header className="safe-top sticky top-0 z-20 border-b border-white/10 bg-ink text-cream shadow-panel">
        <div className="mx-auto flex max-w-4xl items-center justify-between gap-3 px-4 py-3.5">
          <div className="flex items-center gap-3">
            <Link
              to="/admin"
              className="rounded-xl border border-cream/15 bg-white/5 p-2 text-cream/80 transition hover:bg-white/10 hover:text-cream"
              aria-label="Volver al panel"
            >
              <ArrowLeft className="h-4 w-4" />
            </Link>
            <div>
              <h1 className="text-base font-semibold text-cream">Analytics</h1>
              <p className="text-xs text-cream/65">Resumen de turnos y señas</p>
            </div>
          </div>
          <button
            type="button"
            onClick={toggle}
            className="rounded-xl border border-cream/15 bg-white/5 px-3 py-2 text-xs font-semibold text-cream/80 transition hover:bg-white/10"
          >
            {theme === "dark" ? "Claro" : "Oscuro"}
          </button>
        </div>
      </header>

      <main className="mx-auto max-w-4xl space-y-6 px-4 py-6">
        <div className="flex flex-wrap items-center gap-2">
          {[7, 14, 30, 90].map((n) => (
            <button
              key={n}
              type="button"
              onClick={() => setDays(n)}
              className={`min-h-10 rounded-xl px-3 py-2 text-xs font-bold transition ${
                days === n ? "bg-accent text-accent-fg" : "border border-line bg-surface text-muted"
              }`}
            >
              {n} días
            </button>
          ))}
        </div>

        {loading && (
          <div className="flex justify-center py-16 text-muted">
            <Spinner className="h-5 w-5" />
          </div>
        )}

        {error && (
          <p role="alert" className="rounded-xl border border-bad/40 bg-bad-soft p-3 text-sm">
            {error}
          </p>
        )}

        {!loading && data && (
          <>
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
              {[
                ["Turnos activos", data.total],
                ["Confirmados", data.confirmed],
                ["Cancelados", data.cancelled],
                ["Devoluciones", data.refunds_needed],
                ["Señas cobradas", formatMoney(data.deposits_paid)],
                ["Señas pendientes", formatMoney(data.deposits_pending)],
                ["Recordatorios", data.reminders_sent],
                ["Pago pendiente", data.pending_payment],
              ].map(([label, value]) => (
                <div key={label} className="rounded-2xl border border-line bg-surface p-4">
                  <p className="text-[11px] font-bold uppercase tracking-wider text-muted">{label}</p>
                  <p className="mt-1 text-2xl font-extrabold tabular-nums">{value ?? 0}</p>
                </div>
              ))}
            </div>

            <section className="rounded-2xl border border-line bg-surface p-5">
              <div className="mb-4 flex items-center gap-2">
                <BarChart3 className="h-4 w-4 text-accent-text" aria-hidden />
                <h2 className="text-sm font-semibold">Turnos por día</h2>
              </div>
              {(data.by_day ?? []).length === 0 ? (
                <p className="text-sm text-muted">Sin datos en este período.</p>
              ) : (
                <ul className="space-y-2">
                  {data.by_day.map((row) => (
                    <li key={row.day} className="flex items-center gap-3 text-xs">
                      <span className="w-20 shrink-0 tabular-nums text-muted">
                        {formatDisplayDate(row.day)}
                      </span>
                      <div className="h-2 flex-1 overflow-hidden rounded-full bg-surface-2">
                        <div
                          className="h-full rounded-full bg-accent"
                          style={{ width: `${Math.max(6, (Number(row.total) / maxDay) * 100)}%` }}
                        />
                      </div>
                      <span className="w-8 text-right font-bold tabular-nums">{row.total}</span>
                    </li>
                  ))}
                </ul>
              )}
            </section>
          </>
        )}
      </main>
    </div>
  );
}
