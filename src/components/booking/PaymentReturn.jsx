import { useCallback, useEffect, useState } from "react";
import { AlertTriangle, Clock4 } from "lucide-react";
import { supabase } from "../../lib/supabase";
import { BookingSuccess } from "./BookingSuccess";
import { Spinner } from "../ui/Skeleton";

const POLL_MS = 3000;
const MAX_POLLS = 8;

/**
 * Pantalla al volver de Mercado Pago.
 * Usa realtime + poll corto: el resultado real lo escribe el webhook firmado.
 */
export function PaymentReturn({
  appointmentId,
  urlStatus,
  businessName,
  onNewBooking,
  onRetryPayment,
}) {
  const [info, setInfo] = useState(null);
  const [polls, setPolls] = useState(0);
  const [notFound, setNotFound] = useState(false);
  const [retrying, setRetrying] = useState(false);
  const [attempt, setAttempt] = useState(0);

  const fetchStatus = useCallback(async () => {
    const { data, error } = await supabase.rpc("get_appointment_status", {
      p_id: appointmentId,
    });
    if (error || !data) {
      setNotFound(true);
      return null;
    }
    setInfo(data);
    return data;
  }, [appointmentId]);

  useEffect(() => {
    let active = true;
    let timer;
    let count = 0;
    setPolls(0);

    async function tick() {
      const data = await fetchStatus();
      if (!active || !data) return;
      count += 1;
      setPolls(count);
      const waiting = data.status === "pending_payment" && urlStatus !== "failure";
      if (waiting && count < MAX_POLLS) timer = setTimeout(tick, POLL_MS);
    }
    tick();

    const channel = supabase
      .channel(`pay-${appointmentId}`)
      .on(
        "postgres_changes",
        {
          event: "UPDATE",
          schema: "public",
          table: "appointments",
          filter: `id=eq.${appointmentId}`,
        },
        () => {
          fetchStatus();
        }
      )
      .subscribe();

    return () => {
      active = false;
      clearTimeout(timer);
      supabase.removeChannel(channel);
    };
  }, [fetchStatus, urlStatus, attempt, appointmentId]);

  if (notFound) {
    return (
      <div className="space-y-4 text-center">
        <AlertTriangle className="mx-auto h-10 w-10 text-warn" aria-hidden />
        <p className="text-sm text-muted">
          No pudimos encontrar tu reserva. Si pagaste, comunicate con el local.
        </p>
        <button
          onClick={onNewBooking}
          className="rounded-2xl bg-accent px-4 py-3 text-sm font-bold text-accent-fg"
        >
          Volver a reservar
        </button>
      </div>
    );
  }

  if (!info) {
    return (
      <div className="flex items-center justify-center gap-2 py-16 text-sm text-muted" role="status">
        <Spinner /> Verificando tu pago…
      </div>
    );
  }

  if (info.status === "confirmed" && info.payment_status === "paid") {
    return (
      <BookingSuccess
        booking={{
          ...info,
          service_name: info.service_name,
          station_name: info.station_name,
        }}
        businessName={info.business_name ?? businessName}
        businessPhone={info.business_phone}
        timeZone={info.timezone}
        paidDeposit={info.deposit_amount}
        onNewBooking={onNewBooking}
      />
    );
  }

  if (info.payment_status === "refund_needed") {
    return (
      <div
        className="space-y-3 rounded-2xl border border-warn/40 bg-warn-soft p-5 text-center"
        role="alert"
      >
        <AlertTriangle className="mx-auto h-8 w-8 text-warn" aria-hidden />
        <p className="font-semibold text-fg">Recibimos tu pago, pero el horario se ocupó</p>
        <p className="text-sm text-muted">
          Tu reserva venció antes de acreditarse el pago. El local te devolverá la seña o te
          reubicará en otro horario.
        </p>
        <button
          onClick={onNewBooking}
          className="rounded-2xl bg-accent px-4 py-3 text-sm font-bold text-accent-fg"
        >
          Elegir otro horario
        </button>
      </div>
    );
  }

  if (info.status === "cancelled") {
    return (
      <div className="space-y-3 rounded-2xl border border-line bg-surface p-5 text-center">
        <Clock4 className="mx-auto h-8 w-8 text-muted" aria-hidden />
        <p className="font-semibold text-fg">La reserva venció</p>
        <p className="text-sm text-muted">
          Pasaron los 15 minutos sin acreditarse el pago, así que liberamos el horario.
        </p>
        <button
          onClick={onNewBooking}
          className="rounded-2xl bg-accent px-4 py-3 text-sm font-bold text-accent-fg"
        >
          Elegir otro horario
        </button>
      </div>
    );
  }

  if (urlStatus === "failure") {
    return (
      <div
        className="space-y-3 rounded-2xl border border-bad/40 bg-bad-soft p-5 text-center"
        role="alert"
      >
        <AlertTriangle className="mx-auto h-8 w-8 text-bad" aria-hidden />
        <p className="font-semibold text-fg">No se pudo completar el pago</p>
        <p className="text-sm text-muted">
          Tu horario sigue reservado unos minutos. Podés intentar de nuevo.
        </p>
        <button
          disabled={retrying}
          onClick={async () => {
            setRetrying(true);
            await onRetryPayment(appointmentId);
            setRetrying(false);
          }}
          className="rounded-2xl bg-accent px-4 py-3 text-sm font-bold text-accent-fg disabled:opacity-60"
        >
          {retrying ? "Abriendo…" : "Reintentar pago"}
        </button>
      </div>
    );
  }

  return (
    <div
      className="space-y-3 rounded-2xl border border-warn/40 bg-warn-soft p-5 text-center"
      role="status"
    >
      {polls < MAX_POLLS ? (
        <Spinner className="mx-auto h-6 w-6 text-warn" />
      ) : (
        <Clock4 className="mx-auto h-8 w-8 text-warn" aria-hidden />
      )}
      <p className="font-semibold text-fg">
        {polls < MAX_POLLS ? "Confirmando tu pago…" : "Tu pago está en proceso"}
      </p>
      <p className="text-sm text-muted">
        {polls < MAX_POLLS
          ? "Esto toma unos segundos. No cierres esta página."
          : "Mercado Pago todavía no nos confirmó el pago. Apenas se acredite, tu turno queda confirmado."}
      </p>
      {polls >= MAX_POLLS && (
        <button
          onClick={() => setAttempt((a) => a + 1)}
          className="rounded-2xl border border-line bg-surface px-4 py-2.5 text-sm font-semibold text-fg"
        >
          Verificar de nuevo
        </button>
      )}
    </div>
  );
}
