import { CalendarDays, Clock3, Wallet } from "lucide-react";
import { formatMoney } from "../../lib/format";

function StatCard({ icon: Icon, label, value, description, tone = "neutral", accent }) {
  const styles = {
    neutral: {
      card: "border-line/80 bg-surface",
      icon: "bg-accent/10 text-accent-text",
      marker: "bg-accent",
    },
    ok: {
      card: "border-ok/20 bg-gradient-to-br from-ok-soft to-surface",
      icon: "bg-ok/15 text-ok",
      marker: "bg-ok",
    },
    warn: {
      card: "border-warn/25 bg-gradient-to-br from-warn-soft to-surface",
      icon: "bg-warn/15 text-warn",
      marker: "bg-warn",
    },
  };

  const style = styles[tone];

  return (
    <article
      className={`group relative isolate overflow-hidden rounded-2xl border p-4 shadow-sm shadow-black/[0.025] transition-all duration-200 hover:-translate-y-0.5 hover:shadow-md sm:p-5 ${style.card}`}
    >
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="text-xs font-semibold tracking-wide text-muted">{label}</p>
          <p className="mt-2 truncate text-2xl font-extrabold tracking-tight tabular-nums text-fg sm:text-3xl">
            {value}
          </p>
          {description && (
            <p className="mt-1.5 flex items-center gap-1.5 text-[11px] font-medium text-muted sm:text-xs">
              <span className={`h-1.5 w-1.5 rounded-full ${style.marker}`} />
              {description}
            </p>
          )}
        </div>

        <div className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl transition-transform duration-200 group-hover:scale-105 ${style.icon}`}>
          <Icon className="h-5 w-5" aria-hidden />
        </div>
      </div>
      {accent && (
        <div aria-hidden="true" className="pointer-events-none absolute -bottom-8 -right-5 h-24 w-24 rounded-full bg-current opacity-[0.035] blur-xl" />
      )}
    </article>
  );
}

export function StatsCards({ stats }) {
  return (
    <section aria-label="Resumen del día" className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-3">
      <StatCard
        icon={Clock3}
        label="Turnos del día"
        value={stats.total}
        description={stats.upcoming > 0 ? `${stats.upcoming} por atender` : "Agenda del día"}
        tone="neutral"
        accent
      />
      <StatCard
        icon={Wallet}
        label="Señas acreditadas"
        value={formatMoney(stats.paidTotal)}
        description={`${stats.paidCount} ${stats.paidCount === 1 ? "turno pagado" : "turnos pagados"}`}
        tone="ok"
        accent
      />
      <StatCard
        icon={CalendarDays}
        label="Señas pendientes"
        value={stats.pendingCount}
        description={
          stats.transferReportedCount > 0
            ? `${stats.transferReportedCount} por confirmar transferencia`
            : `${stats.noneCount} ${stats.noneCount === 1 ? "turno sin seña" : "turnos sin seña"}`
        }
        tone={
          stats.transferReportedCount > 0
            ? "warn"
            : stats.pendingCount > 0
              ? "warn"
              : "neutral"
        }
        accent
      />
    </section>
  );
}
