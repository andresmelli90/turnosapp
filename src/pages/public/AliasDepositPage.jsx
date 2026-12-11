import { useCallback, useEffect, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { supabase } from "../../lib/supabase";
import { buildIcsDataUrl } from "../../lib/calendar";
import { whatsappUrl } from "../../lib/format";
import { APP_NAME } from "../../lib/brand";

const POLL_MS = 4000;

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
      <span style={{ fontWeight: 700, textAlign: "right", wordBreak: "break-word" }}>{value}</span>
    </div>
  );
}

function CopyField({ label, value }) {
  const [copied, setCopied] = useState(false);
  if (!value) return null;

  async function copy() {
    try {
      await navigator.clipboard.writeText(String(value));
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      /* clipboard puede fallar */
    }
  }

  return (
    <div
      style={{
        display: "flex",
        alignItems: "center",
        justifyContent: "space-between",
        gap: 12,
        padding: "12px 0",
        borderBottom: "1px solid #f0efeb",
        fontSize: 14,
      }}
    >
      <div style={{ minWidth: 0 }}>
        <div style={{ color: "#5a6f78", fontSize: 12 }}>{label}</div>
        <div style={{ fontWeight: 800, marginTop: 2, wordBreak: "break-word" }}>{value}</div>
      </div>
      <button
        type="button"
        onClick={copy}
        style={{
          flexShrink: 0,
          border: "1px solid #d5e0e4",
          background: "#fff",
          borderRadius: 12,
          padding: "8px 12px",
          fontSize: 12,
          fontWeight: 700,
          cursor: "pointer",
        }}
      >
        {copied ? "Copiado" : "Copiar"}
      </button>
    </div>
  );
}

/**
 * Resumen de seña por transferencia (/confirmacion).
 * Tema claro hardcodeado, igual que /pago.
 */
export function AliasDepositPage() {
  const [params] = useSearchParams();
  const appointmentId = params.get("appointmentId") || "";

  const [info, setInfo] = useState(null);
  const [notFound, setNotFound] = useState(false);
  const [reporting, setReporting] = useState(false);
  const [reportError, setReportError] = useState(null);
  const [linkCopied, setLinkCopied] = useState(false);
  const [transferReference, setTransferReference] = useState("");

  useEffect(() => {
    const root = document.documentElement;
    root.setAttribute("data-theme", "light");
    root.style.colorScheme = "only light";
    const meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.content = "#0d7377";
    document.title = `Transferí la seña · ${APP_NAME}`;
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

  useEffect(() => {
    let active = true;
    let timer;

    async function tick() {
      const data = await fetchStatus();
      if (!active || !data) return;
      const waiting =
        data.status === "pending_payment" && data.payment_status === "pending";
      if (waiting) timer = setTimeout(tick, POLL_MS);
    }
    tick();

    const channel = appointmentId
      ? supabase
          .channel(`alias-page-${appointmentId}`)
          .on(
            "postgres_changes",
            {
              event: "UPDATE",
              schema: "public",
              table: "appointments",
              filter: `id=eq.${appointmentId}`,
            },
            () => fetchStatus()
          )
          .subscribe()
      : null;

    return () => {
      active = false;
      clearTimeout(timer);
      if (channel) supabase.removeChannel(channel);
    };
  }, [fetchStatus, appointmentId]);

  async function handleReported() {
    if (!appointmentId || reporting) return;
    setReporting(true);
    setReportError(null);
    const ref = transferReference.trim().slice(0, 80);
    try {
      const { data, error } = await supabase.rpc("report_deposit_transfer", {
        p_appointment_id: appointmentId,
        p_transfer_reference: ref || null,
      });
      if (error) {
        const msg = String(error.message || "");
        if (msg.includes("expired")) {
          setReportError("El tiempo para transferir venció. Reservá de nuevo.");
        } else if (msg.includes("not_pending")) {
          await fetchStatus();
        } else if (msg.includes("invalid_reference")) {
          setReportError("La referencia es demasiado larga. Usá hasta 80 caracteres.");
        } else {
          setReportError("No pudimos avisar al local. Probá de nuevo.");
        }
        return;
      }
      setInfo((prev) =>
        prev
          ? {
              ...prev,
              transfer_reported_at:
                data?.transfer_reported_at || new Date().toISOString(),
              transfer_reference:
                data?.transfer_reference ?? (ref || prev.transfer_reference),
            }
          : prev
      );
    } finally {
      setReporting(false);
    }
  }

  async function copyPageLink() {
    try {
      await navigator.clipboard.writeText(window.location.href);
      setLinkCopied(true);
      setTimeout(() => setLinkCopied(false), 2000);
    } catch {
      /* clipboard puede fallar */
    }
  }

  const bookAgainHref = info?.booking_slug ? `/${info.booking_slug}` : "/";
  const reported = Boolean(info?.transfer_reported_at);
  const confirmed =
    info?.status === "confirmed" &&
    (info?.payment_status === "paid" || info?.payment_status === "not_required");

  const waBusiness =
    info?.business_phone &&
    whatsappUrl(
      info.business_phone,
      `Hola ${info.business_name}, ya transferí la seña de ${money(info.deposit_amount)} para mi turno del ${formatDay(info.date)} a las ${String(info.start_time || "").slice(0, 5)} hs.${
        info.transfer_reference
          ? ` Referencia / nº de operación: ${info.transfer_reference}.`
          : ""
      }`
    );

  return (
    <div style={page}>
      <main style={card}>
        {!appointmentId || notFound ? (
          <div style={box}>
            <div style={{ fontSize: 40, textAlign: "center" }}>⚠️</div>
            <h1 style={{ ...title, textAlign: "center" }}>No encontramos tu reserva</h1>
            <p style={{ ...muted, textAlign: "center" }}>
              Si ya transferiste, escribile al local con el comprobante.
            </p>
            <Link to="/" style={{ ...btnPrimary, marginTop: 20 }}>
              Ir al inicio
            </Link>
          </div>
        ) : !info ? (
          <div style={{ ...box, textAlign: "center", padding: 40 }}>
            <p style={{ ...muted, fontWeight: 600 }}>Cargando datos de transferencia…</p>
          </div>
        ) : confirmed ? (
          <ConfirmedSummary info={info} bookAgainHref={bookAgainHref} />
        ) : info.status === "cancelled" ? (
          <div style={box}>
            <div style={{ fontSize: 40, textAlign: "center" }}>⏳</div>
            <h1 style={{ ...title, textAlign: "center" }}>La reserva venció</h1>
            <p style={{ ...muted, textAlign: "center" }}>
              Liberamos el horario. Si ya transferiste, contactá al local con el comprobante.
            </p>
            <a href={bookAgainHref} style={{ ...btnPrimary, marginTop: 16 }}>
              Elegir otro horario
            </a>
          </div>
        ) : (
          <div style={box}>
            <div style={{ fontSize: 40, textAlign: "center" }}>💸</div>
            <h1 style={{ ...title, textAlign: "center" }}>
              {reported ? "Avisamos al local" : "Transferí la seña"}
            </h1>
            <p style={{ ...muted, textAlign: "center" }}>
              {reported
                ? "Cuando acrediten tu transferencia, el turno queda confirmado. Podés dejar esta página abierta o copiar el link para no perderlo."
                : `Reservamos tu horario. Transferí ${money(info.deposit_amount)} y después tocá “Ya transferí”.`}
            </p>

            <div style={{ marginTop: 8 }}>
              <CopyField label="Monto a transferir" value={money(info.deposit_amount)} />
              <CopyField label="Alias / CBU / CVU" value={info.transfer_alias} />
              <CopyField label="Titular" value={info.transfer_holder_name} />
              <CopyField label="CUIT / CUIL" value={info.transfer_cuit} />
              {info.transfer_notes && (
                <p style={{ ...muted, marginTop: 12, background: "#f4f8f9", borderRadius: 12, padding: 12 }}>
                  {info.transfer_notes}
                </p>
              )}
            </div>

            <div style={{ marginTop: 8 }}>
              <Row label="Local" value={info.business_name} />
              <Row label="Servicio" value={info.service_name} />
              <Row label="Día" value={formatDay(info.date)} />
              <Row
                label="Horario"
                value={
                  info.start_time
                    ? `${String(info.start_time).slice(0, 5)} – ${String(info.end_time || "").slice(0, 5)} hs`
                    : null
                }
              />
            </div>

            {!reported ? (
              <>
                <div style={{ marginTop: 16 }}>
                  <label
                    htmlFor="transfer-reference"
                    style={{ display: "block", fontSize: 12, fontWeight: 700, color: "#5a6f78", marginBottom: 6 }}
                  >
                    Nº de operación o referencia{" "}
                    <span style={{ fontWeight: 500 }}>(opcional)</span>
                  </label>
                  <input
                    id="transfer-reference"
                    type="text"
                    maxLength={80}
                    value={transferReference}
                    onChange={(e) => setTransferReference(e.target.value)}
                    placeholder="Ej. nº de operación de Mercado Pago"
                    style={{
                      width: "100%",
                      boxSizing: "border-box",
                      border: "1px solid #d5e0e4",
                      borderRadius: 14,
                      padding: "12px 14px",
                      fontSize: 14,
                      fontWeight: 600,
                      background: "#fff",
                      color: "#0c1a1f",
                      outline: "none",
                    }}
                  />
                  <p style={{ ...muted, fontSize: 12, marginTop: 6 }}>
                    Ayuda al local a reconocer tu transferencia (últimos dígitos, nº de
                    operación, etc.).
                  </p>
                </div>
                <button
                  type="button"
                  disabled={reporting}
                  onClick={handleReported}
                  style={{ ...btnPrimary, marginTop: 12, opacity: reporting ? 0.6 : 1 }}
                >
                  {reporting ? "Avisando…" : "Ya transferí"}
                </button>
                {reportError && (
                  <p style={{ ...muted, color: "#b91c1c", marginTop: 10, textAlign: "center" }}>
                    {reportError}
                  </p>
                )}
              </>
            ) : (
              <div
                style={{
                  marginTop: 16,
                  borderRadius: 16,
                  border: "1px solid #a7f3d0",
                  background: "#ecfdf5",
                  padding: 14,
                  textAlign: "center",
                }}
              >
                <p style={{ margin: 0, fontWeight: 700, color: "#047857", fontSize: 14 }}>
                  Esperando confirmación del local
                </p>
                <p style={{ ...muted, marginTop: 6 }}>
                  Te avisamos acá apenas acrediten la seña.
                </p>
                {info.transfer_reference && (
                  <p style={{ ...muted, marginTop: 8, fontWeight: 600 }}>
                    Referencia enviada: {info.transfer_reference}
                  </p>
                )}
              </div>
            )}

            <button type="button" onClick={copyPageLink} style={btnSecondary}>
              {linkCopied ? "Link copiado" : "Copiar link"}
            </button>

            {waBusiness && (
              <a href={waBusiness} target="_blank" rel="noopener noreferrer" style={btnSecondary}>
                Escribir al local por WhatsApp
              </a>
            )}
            <a href={bookAgainHref} style={btnSecondary}>
              Volver a la agenda
            </a>
          </div>
        )}
      </main>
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
      <div style={{ marginTop: 16 }}>
        <Row label="Local" value={info.business_name} />
        <Row label="Servicio" value={info.service_name} />
        <Row label="Día" value={formatDay(info.date)} />
        <Row label="Horario" value={start && end ? `${start} – ${end} hs` : null} />
        <Row label="Atiende" value={info.station_name} />
        {info.booking_code ? (
          <Row label="Código" value={String(info.booking_code).toUpperCase()} />
        ) : null}
      </div>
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
