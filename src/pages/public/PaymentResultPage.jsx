import { useCallback, useEffect, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { supabase } from "../../lib/supabase";
import { buildIcsDataUrl } from "../../lib/calendar";
import { APP_NAME } from "../../lib/brand";

const POLL_MS = 2500;
const MAX_POLLS = 24; // ~60s; mientras tanto se llama confirm-mp-payment

/** Estilos fijos claros: no dependen de tokens ni de prefers-color-scheme. */
const page = {
  minHeight: "100dvh",
  margin: 0,
  background: "#f4f8f9",
  color: "#0c1a1f",
  fontFamily: '"DM Sans", "Segoe UI", system-ui, sans-serif',
};
const card = {
  maxWidth: 420,
  margin: "0 auto",
  paddingTop: "max(28px, env(safe-area-inset-top, 0px))",
  paddingRight: 20,
  paddingBottom: "max(40px, calc(24px + env(safe-area-inset-bottom, 0px)))",
  paddingLeft: 20,
};
const box = {
  background: "#ffffff",
  border: "1px solid #d5e0e4",
  borderRadius: 20,
  padding: 20,
  boxShadow: "0 8px 30px rgba(0,0,0,0.04)",
};
const btnPrimary = {
  display: "block",
  width: "100%",
  textAlign: "center",
  background: "#0d7377",
  color: "#ffffff",
  fontWeight: 700,
  fontSize: 14,
  padding: "14px 16px",
  borderRadius: 16,
  border: "none",
  textDecoration: "none",
  cursor: "pointer",
  boxSizing: "border-box",
};
const btnSecondary = {
  ...btnPrimary,
  background: "#ffffff",
  color: "#0c1a1f",
  border: "1px solid #d5e0e4",
  marginTop: 10,
};
const muted = { color: "#5a6f78", fontSize: 14, lineHeight: 1.55, margin: 0 };
const title = { fontSize: 22, fontWeight: 800, margin: "12px 0 8px", letterSpacing: "-0.02em" };

function formatDay(iso) {
  if (!iso) return "";
  const [y, m, d] = String(iso).split("-").map(Number);
  const dt = new Date(y, m - 1, d);
  const txt = dt.toLocaleDateString("es-AR", {
    weekday: "long",
    day: "numeric",
    month: "long",
  });
  return txt.charAt(0).toUpperCase() + txt.slice(1);
}

function money(n) {
  return Number(n ?? 0).toLocaleString("es-AR", {
    style: "currency",
    currency: "ARS",
    maximumFractionDigits: 0,
  });
}

function Row({ label, value }) {
  if (!value) return null;
  return (
    <div
      style={{
        display: "flex",
        justifyContent: "space-between",
        gap: 12,
        padding: "12px 0",
        borderBottom: "1px solid #f0efeb",
        fontSize: 14,
      }}
    >
      <span style={{ color: "#5a6f78" }}>{label}</span>
      <span style={{ fontWeight: 700, textAlign: "right" }}>{value}</span>
    </div>
  );
}

function isConfirmed(data) {
  return (
    data?.status === "confirmed" &&
    (data?.payment_status === "paid" || data?.payment_status === "not_required")
  );
}

function isStillWaiting(data, urlStatus) {
  if (!data || urlStatus === "failure") return false;
  if (data.payment_status === "refund_needed") return false;
  if (data.status === "cancelled") return false;
  return data.status === "pending_payment" || data.payment_status === "pending";
}

/**
 * Página dedicada al retorno de Mercado Pago (/pago).
 * Tema claro hardcodeado para no verse afectada por el WebView oscuro de MP.
 */
export function PaymentResultPage() {
  const [params] = useSearchParams();
  const appointmentId =
    params.get("appointmentId") || params.get("external_reference") || "";
  const urlStatus = params.get("payment") || params.get("status") || "success";
  const mpPaymentId =
    params.get("payment_id") ||
    params.get("collection_id") ||
    params.get("paymentId") ||
    "";

  const [info, setInfo] = useState(null);
  const [polls, setPolls] = useState(0);
  const [notFound, setNotFound] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [retrying, setRetrying] = useState(false);

  useEffect(() => {
    const root = document.documentElement;
    root.setAttribute("data-theme", "light");
    root.style.colorScheme = "only light";
    const meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.content = "#0d7377";
    document.title = `Estado de tu pago · ${APP_NAME}`;
    return () => {
      root.style.colorScheme = "";
    };
  }, []);

  const fetchStatus = useCallback(async () => {
    if (!appointmentId) {
      setNotFound(true);
      return null;
    }
    const { data, error } = await supabase.rpc("get_appointment_status", {
      p_id: appointmentId,
    });
    if (error || !data) {
      setNotFound(true);
      return null;
    }
    setInfo(data);
    setNotFound(false);
    return data;
  }, [appointmentId]);

  const reconcileWithMp = useCallback(async () => {
    if (!appointmentId || urlStatus === "failure") return null;
    try {
      const { data, error } = await supabase.functions.invoke("confirm-mp-payment", {
        body: {
          appointmentId,
          paymentId: mpPaymentId && /^\d+$/.test(mpPaymentId) ? mpPaymentId : undefined,
        },
      });
      if (error) {
        console.warn("confirm-mp-payment:", error.message || error);
        return null;
      }
      return data;
    } catch (err) {
      console.warn("confirm-mp-payment failed:", err);
      return null;
    }
  }, [appointmentId, mpPaymentId, urlStatus]);

  useEffect(() => {
    let active = true;
    let timer;
    let count = 0;
    setPolls(0);

    async function tick() {
      // Primero intentar reconciliar con MP (no depender solo del webhook).
      if (urlStatus !== "failure") {
        await reconcileWithMp();
      }
      const data = await fetchStatus();
      if (!active || !data) return;
      count += 1;
      setPolls(count);
      if (isConfirmed(data) || !isStillWaiting(data, urlStatus)) return;
      if (count < MAX_POLLS) timer = setTimeout(tick, POLL_MS);
    }
    tick();

    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [fetchStatus, reconcileWithMp, urlStatus, attempt]);

  async function retryPayment() {
    setRetrying(true);
    try {
      const { data, error } = await supabase.functions.invoke(
        "create-deposit-preference",
        { body: { appointmentId } }
      );
      if (error || !data?.initPoint) {
        alert("No pudimos abrir Mercado Pago. Probá de nuevo en unos segundos.");
        return;
      }
      window.location.assign(data.initPoint);
    } finally {
      setRetrying(false);
    }
  }

  const bookAgainHref = info?.booking_slug ? `/${info.booking_slug}` : "/";

  return (
    <div style={page}>
      <main style={card}>
        {!appointmentId || notFound ? (
          <div style={box}>
            <div style={{ fontSize: 40, textAlign: "center" }}>⚠️</div>
            <h1 style={{ ...title, textAlign: "center" }}>No encontramos tu reserva</h1>
            <p style={{ ...muted, textAlign: "center" }}>
              Si ya pagaste, escribile al local con el comprobante de Mercado Pago.
            </p>
            <Link to="/" style={{ ...btnPrimary, marginTop: 20 }}>
              Ir al inicio
            </Link>
          </div>
        ) : !info ? (
          <div style={{ ...box, textAlign: "center", padding: 40 }}>
            <div
              style={{
                width: 28,
                height: 28,
                margin: "0 auto 16px",
                border: "3px solid #d5e0e4",
                borderTopColor: "#0d7377",
                borderRadius: "50%",
                animation: "spin 0.8s linear infinite",
              }}
            />
            <p style={{ ...muted, fontWeight: 600 }}>Verificando tu pago…</p>
            <style>{`@keyframes spin { to { transform: rotate(360deg); } }`}</style>
          </div>
        ) : isConfirmed(info) ? (
          <ConfirmedSummary info={info} bookAgainHref={bookAgainHref} />
        ) : info.payment_status === "refund_needed" ? (
          <div style={box}>
            <div style={{ fontSize: 40, textAlign: "center" }}>⚠️</div>
            <h1 style={{ ...title, textAlign: "center" }}>Pago recibido, horario ocupado</h1>
            <p style={{ ...muted, textAlign: "center" }}>
              Tu reserva venció antes de acreditarse. El local te devolverá la seña o te
              reubicará.
            </p>
            <SummaryList info={info} />
            <a href={bookAgainHref} style={{ ...btnPrimary, marginTop: 16 }}>
              Elegir otro horario
            </a>
          </div>
        ) : info.status === "cancelled" ? (
          <div style={box}>
            <div style={{ fontSize: 40, textAlign: "center" }}>⏳</div>
            <h1 style={{ ...title, textAlign: "center" }}>La reserva venció</h1>
            <p style={{ ...muted, textAlign: "center" }}>
              Pasaron los 15 minutos sin acreditarse el pago y liberamos el horario.
            </p>
            <a href={bookAgainHref} style={{ ...btnPrimary, marginTop: 16 }}>
              Elegir otro horario
            </a>
          </div>
        ) : urlStatus === "failure" || urlStatus === "rejected" ? (
          <div style={box}>
            <div style={{ fontSize: 40, textAlign: "center" }}>❌</div>
            <h1 style={{ ...title, textAlign: "center" }}>No se completó el pago</h1>
            <p style={{ ...muted, textAlign: "center" }}>
              Tu horario sigue reservado unos minutos. Podés intentar de nuevo.
            </p>
            <SummaryList info={info} />
            <button
              type="button"
              disabled={retrying}
              onClick={retryPayment}
              style={{ ...btnPrimary, marginTop: 16, opacity: retrying ? 0.6 : 1 }}
            >
              {retrying ? "Abriendo…" : "Reintentar pago"}
            </button>
            <a href={bookAgainHref} style={btnSecondary}>
              Elegir otro horario
            </a>
          </div>
        ) : (
          <div style={{ ...box, textAlign: "center" }}>
            {polls < MAX_POLLS ? (
              <div
                style={{
                  width: 28,
                  height: 28,
                  margin: "0 auto 16px",
                  border: "3px solid #d5e0e4",
                  borderTopColor: "#0d7377",
                  borderRadius: "50%",
                  animation: "spin 0.8s linear infinite",
                }}
              />
            ) : (
              <div style={{ fontSize: 40 }}>⏳</div>
            )}
            <h1 style={title}>
              {polls < MAX_POLLS ? "Confirmando tu pago…" : "Pago en proceso"}
            </h1>
            <p style={muted}>
              {polls < MAX_POLLS
                ? "Esto toma unos segundos. No cierres esta página."
                : "Todavía no pudimos confirmar con Mercado Pago. Tocá verificar de nuevo o esperá un momento."}
            </p>
            <SummaryList info={info} />
            {polls >= MAX_POLLS && (
              <button
                type="button"
                onClick={() => setAttempt((a) => a + 1)}
                style={{ ...btnSecondary, marginTop: 16 }}
              >
                Verificar de nuevo
              </button>
            )}
            <style>{`@keyframes spin { to { transform: rotate(360deg); } }`}</style>
          </div>
        )}
      </main>
    </div>
  );
}

function SummaryList({ info }) {
  const start = String(info.start_time || "").slice(0, 5);
  const end = String(info.end_time || "").slice(0, 5);
  return (
    <div style={{ marginTop: 16 }}>
      <Row label="Local" value={info.business_name} />
      <Row label="Servicio" value={info.service_name} />
      <Row label="Día" value={formatDay(info.date)} />
      <Row label="Horario" value={start && end ? `${start} – ${end} hs` : null} />
      <Row label="Atiende" value={info.station_name} />
      {Number(info.deposit_amount) > 0 && (
        <Row label="Seña" value={money(info.deposit_amount)} />
      )}
    </div>
  );
}

function ConfirmedSummary({ info, bookAgainHref }) {
  const start = String(info.start_time || "").slice(0, 5);
  const end = String(info.end_time || "").slice(0, 5);
  const manageUrl = info.booking_code
    ? `${window.location.origin}/gestionar/${String(info.booking_code).toUpperCase()}`
    : info.cancel_token
      ? `${window.location.origin}/cancel/${info.cancel_token}`
      : null;
  const icsUrl = buildIcsDataUrl({
    title: `${info.service_name} · ${info.business_name}`,
    date: info.date,
    startTime: start,
    endTime: end,
    description: `Turno en ${info.business_name}`,
    timeZone: info.timezone,
  });
  const slugHref = info.booking_slug ? `/${info.booking_slug}` : bookAgainHref;

  return (
    <div style={box}>
      <div style={{ fontSize: 48, textAlign: "center", lineHeight: 1 }}>✓</div>
      <h1 style={{ ...title, textAlign: "center", color: "#047857" }}>
        ¡Turno confirmado!
      </h1>
      <p style={{ ...muted, textAlign: "center" }}>
        Te esperamos en {info.business_name}.
        {Number(info.deposit_amount) > 0
          ? ` Seña ${money(info.deposit_amount)} acreditada.`
          : ""}
      </p>
      {info.booking_code && (
        <p style={{ ...muted, textAlign: "center", marginTop: 8 }}>
          Código:{" "}
          <strong style={{ color: "#0c1a1f", letterSpacing: "0.12em" }}>
            {String(info.booking_code).toUpperCase()}
          </strong>
        </p>
      )}
      <SummaryList info={info} />
      <div style={{ marginTop: 20 }}>
        <a href={icsUrl} download="turno.ics" style={btnPrimary}>
          Agregar a mi calendario
        </a>
        {manageUrl && (
          <a href={manageUrl} style={btnSecondary}>
            Gestionar / cancelar mi turno
          </a>
        )}
        <a href={slugHref} style={btnSecondary}>
          Reservar otro turno
        </a>
      </div>
    </div>
  );
}
