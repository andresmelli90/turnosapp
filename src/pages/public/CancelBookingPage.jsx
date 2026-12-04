import { useEffect, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { AlertTriangle, CheckCircle2, XCircle } from "lucide-react";
import { supabase } from "../../lib/supabase";
import { formatLongDate } from "../../lib/dates";
import { Spinner } from "../../components/ui/Skeleton";
import { Button } from "../../components/ui/Button";
import { usePublicLightTheme } from "../../hooks/usePublicLightTheme";

export function CancelBookingPage() {
  usePublicLightTheme();
  const { token } = useParams();
  const [loading, setLoading] = useState(true);
  const [booking, setBooking] = useState(null);
  const [error, setError] = useState(null);
  const [cancelling, setCancelling] = useState(false);
  const [done, setDone] = useState(false);

  useEffect(() => {
    let active = true;
    (async () => {
      setLoading(true);
      setError(null);
      const { data, error: rpcErr } = await supabase.rpc("get_booking_by_token", {
        p_token: token,
      });
      if (!active) return;
      if (rpcErr || !data) {
        setError("No encontramos este turno. El enlace puede ser inválido o haber expirado.");
        setLoading(false);
        return;
      }
      setBooking(data);
      if (data.status === "cancelled") setDone(true);
      setLoading(false);
    })();
    return () => {
      active = false;
    };
  }, [token]);

  async function handleCancel() {
    setCancelling(true);
    setError(null);
    const { error: rpcErr } = await supabase.rpc("cancel_booking_by_token", {
      p_token: token,
    });
    setCancelling(false);
    if (rpcErr) {
      const msg = String(rpcErr.message || "");
      if (msg.includes("too_late")) {
        setError("Ya no se puede cancelar online (faltan menos de 2 horas). Comunicate con el local.");
      } else {
        setError("No se pudo cancelar el turno. Intentá de nuevo o escribile al local.");
      }
      return;
    }
    if (booking?.id) {
      supabase.functions
        .invoke("send-appointment-email", {
          body: { appointmentId: booking.id, type: "cancellation" },
        })
        .catch(() => {});
    }
    setDone(true);
  }

  if (loading) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-bg text-muted">
        <Spinner className="h-5 w-5" />
      </div>
    );
  }

  return (
    <main className="mx-auto min-h-screen max-w-md space-y-5 bg-bg px-4 py-10 text-fg">
      <h1 className="text-xl font-extrabold tracking-tight">Gestionar turno</h1>

      {error && !booking && (
        <div className="space-y-3 rounded-2xl border border-warn/40 bg-warn-soft p-5 text-center">
          <AlertTriangle className="mx-auto h-8 w-8 text-warn" aria-hidden />
          <p className="text-sm text-fg">{error}</p>
          <Link to="/" className="text-sm font-semibold text-accent-text underline">
            Ir al inicio
          </Link>
        </div>
      )}

      {booking && (
        <>
          <dl className="divide-y divide-line rounded-2xl border border-line bg-surface text-sm">
            {[
              ["Local", booking.business_name],
              ["Servicio", booking.service_name],
              ["Día", formatLongDate(booking.date)],
              ["Horario", `${String(booking.start_time).slice(0, 5)} – ${String(booking.end_time).slice(0, 5)} hs`],
              booking.station_name ? ["Atiende", booking.station_name] : null,
              ["Estado", booking.status === "cancelled" ? "Cancelado" : "Activo"],
            ]
              .filter(Boolean)
              .map(([k, v]) => (
                <div key={k} className="flex justify-between gap-4 px-4 py-3">
                  <dt className="shrink-0 text-muted">{k}</dt>
                  <dd className="min-w-0 truncate text-right font-semibold">{v}</dd>
                </div>
              ))}
          </dl>

          {done ? (
            <div className="space-y-3 rounded-2xl border border-ok/30 bg-ok-soft p-5 text-center">
              <CheckCircle2 className="mx-auto h-8 w-8 text-ok" aria-hidden />
              <p className="font-semibold">Turno cancelado</p>
              <p className="text-sm text-muted">El horario quedó liberado. Podés reservar otro cuando quieras.</p>
              {booking.slug && (
                <Link to={`/${booking.slug}`}>
                  <Button className="w-full">Reservar otro turno</Button>
                </Link>
              )}
            </div>
          ) : (
            <div className="space-y-3">
              {error && (
                <p role="alert" className="rounded-xl border border-bad/40 bg-bad-soft px-3 py-2 text-sm">
                  {error}
                </p>
              )}
              <Button variant="danger" className="w-full" disabled={cancelling} onClick={handleCancel}>
                <XCircle className="h-4 w-4" aria-hidden />
                {cancelling ? "Cancelando…" : "Cancelar mi turno"}
              </Button>
              <p className="text-center text-[11px] text-muted">
                Solo se puede cancelar online hasta 2 horas antes del horario.
              </p>
            </div>
          )}
        </>
      )}
    </main>
  );
}
