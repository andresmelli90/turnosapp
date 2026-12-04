import { useCallback, useEffect, useMemo, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import {
  AlertTriangle,
  CalendarClock,
  CheckCircle2,
  ClipboardCopy,
  Search,
  XCircle,
} from "lucide-react";
import { supabase } from "../../lib/supabase";
import {
  DEFAULT_TIMEZONE,
  formatDisplayDate,
  formatLongDate,
  getNextDays,
  nowInTimezone,
  shiftISODate,
} from "../../lib/dates";
import { formatBookingCode, normalizeBookingCode } from "../../lib/bookingCode";
import { getAvailableSlots, indexAppointments } from "../../utils/availability";
import { Spinner } from "../../components/ui/Skeleton";
import { Button } from "../../components/ui/Button";
import { ConfirmDialog } from "../../components/ui/ConfirmDialog";
import { usePublicLightTheme } from "../../hooks/usePublicLightTheme";

function money(amount) {
  const n = Number(amount);
  if (!Number.isFinite(n) || n <= 0) return null;
  return n.toLocaleString("es-AR", {
    style: "currency",
    currency: "ARS",
    maximumFractionDigits: 0,
  });
}

function hasPaidDeposit(booking) {
  if (!booking) return false;
  const ps = booking.payment_status;
  return (
    (ps === "paid" || ps === "refund_needed") && Number(booking.deposit_amount) > 0
  );
}

const FIELD =
  "w-full rounded-xl border border-line bg-bg px-3.5 py-3 text-sm text-fg outline-none transition focus:border-accent focus:ring-2 focus:ring-accent/15";

const RESCHEDULE_ERRORS = {
  slot_taken: "Ese horario acaba de ocuparse. Elegí otro.",
  outside_schedule: "Ese horario no está disponible.",
  schedule_blocked: "Ese día o franja está cerrado.",
  slot_in_past: "Ese horario ya pasó.",
  date_in_past: "Esa fecha ya pasó.",
  too_late: "Ya no se puede cambiar online (faltan menos de 2 horas).",
  appointment_cancelled: "Este turno ya está cancelado.",
  station_not_found: "Ese puesto no está disponible.",
  not_found: "No encontramos este turno.",
};

function statusLabel(booking) {
  if (!booking) return "";
  if (booking.status === "cancelled") return "Cancelado";
  if (booking.status === "pending_payment") return "Pendiente de seña";
  return "Confirmado";
}

function BookingSummary({ booking }) {
  const start = String(booking.start_time).slice(0, 5);
  const end = String(booking.end_time).slice(0, 5);
  return (
    <dl className="divide-y divide-line rounded-2xl border border-line bg-surface text-sm">
      {[
        ["Código", formatBookingCode(booking.booking_code)],
        ["Local", booking.business_name],
        ["Servicio", booking.service_name],
        ["Día", formatLongDate(booking.date)],
        ["Horario", `${start} – ${end} hs`],
        booking.station_name ? ["Atiende", booking.station_name] : null,
        ["Estado", statusLabel(booking)],
      ]
        .filter(Boolean)
        .map(([k, v]) => (
          <div key={k} className="flex justify-between gap-4 px-4 py-3">
            <dt className="shrink-0 text-muted">{k}</dt>
            <dd className="min-w-0 truncate text-right font-semibold tabular-nums">{v}</dd>
          </div>
        ))}
    </dl>
  );
}

export function ManageBookingPage() {
  usePublicLightTheme();
  const navigate = useNavigate();
  const { code: codeParam, token: tokenParam } = useParams();
  const [codeInput, setCodeInput] = useState("");
  const [loading, setLoading] = useState(Boolean(codeParam || tokenParam));
  const [booking, setBooking] = useState(null);
  const [error, setError] = useState(null);
  const [cancelling, setCancelling] = useState(false);
  const [confirmCancelOpen, setConfirmCancelOpen] = useState(false);
  const [cancelled, setCancelled] = useState(false);
  const [mode, setMode] = useState("detail"); // detail | reschedule
  const [copied, setCopied] = useState(false);

  const [stations, setStations] = useState([]);
  const [schedules, setSchedules] = useState([]);
  const [blocks, setBlocks] = useState([]);
  const [busy, setBusy] = useState([]);
  const [availLoading, setAvailLoading] = useState(false);
  const [stationId, setStationId] = useState("");
  const [pickedDate, setPickedDate] = useState("");
  const [pickedSlot, setPickedSlot] = useState("");
  const [savingReschedule, setSavingReschedule] = useState(false);

  const timeZone = booking?.timezone || DEFAULT_TIMEZONE;
  const todayIso = nowInTimezone(timeZone).dateStr;
  const windowDays = 14;
  const days = useMemo(() => getNextDays(windowDays, timeZone), [timeZone]);

  const loadByToken = useCallback(async (token) => {
    const { data, error: rpcErr } = await supabase.rpc("get_booking_by_token", {
      p_token: token,
    });
    if (rpcErr || !data) return null;
    return data;
  }, []);

  const loadByCode = useCallback(async (raw) => {
    const code = normalizeBookingCode(raw);
    if (code.length < 4) return null;
    const { data, error: rpcErr } = await supabase.rpc("get_booking_by_code", {
      p_code: code,
    });
    if (rpcErr || !data) return null;
    return data;
  }, []);

  useEffect(() => {
    let active = true;
    (async () => {
      if (!codeParam && !tokenParam) {
        setLoading(false);
        return;
      }
      setLoading(true);
      setError(null);
      setCancelled(false);
      setMode("detail");
      try {
        const data = tokenParam
          ? await loadByToken(tokenParam)
          : await loadByCode(codeParam);
        if (!active) return;
        if (!data) {
          setBooking(null);
          setError(
            "No encontramos ese turno. Revisá el código o pedile al local que te reenvíe el enlace."
          );
        } else {
          setBooking(data);
          if (data.status === "cancelled") setCancelled(true);
          if (data.booking_code && tokenParam) {
            navigate(`/gestionar/${normalizeBookingCode(data.booking_code)}`, {
              replace: true,
            });
          }
        }
      } finally {
        if (active) setLoading(false);
      }
    })();
    return () => {
      active = false;
    };
  }, [codeParam, tokenParam, loadByCode, loadByToken, navigate]);

  async function handleSearch(e) {
    e.preventDefault();
    const code = normalizeBookingCode(codeInput);
    if (code.length < 4) {
      setError("Ingresá el código de reserva (6 caracteres).");
      return;
    }
    navigate(`/gestionar/${code}`);
  }

  async function handleCancel() {
    if (!booking?.cancel_token) return;
    setCancelling(true);
    setError(null);
    const { error: rpcErr } = await supabase.rpc("cancel_booking_by_token", {
      p_token: booking.cancel_token,
    });
    setCancelling(false);
    if (rpcErr) {
      setConfirmCancelOpen(false);
      const msg = String(rpcErr.message || "");
      if (msg.includes("too_late")) {
        setError(
          "Ya no se puede cancelar online (faltan menos de 2 horas). Comunicate con el local."
        );
      } else {
        setError("No se pudo cancelar. Intentá de nuevo o escribile al local.");
      }
      return;
    }
    if (booking.id) {
      supabase.functions
        .invoke("send-appointment-email", {
          body: { appointmentId: booking.id, type: "cancellation" },
        })
        .catch(() => {});
    }
    setConfirmCancelOpen(false);
    setCancelled(true);
    setBooking((prev) =>
      prev
        ? { ...prev, status: "cancelled", can_cancel: false, can_reschedule: false }
        : prev
    );
    setMode("detail");
  }

  async function startReschedule() {
    if (!booking?.can_reschedule) return;
    setMode("reschedule");
    setError(null);
    setStationId(booking.station_id || "");
    setPickedDate(booking.date || todayIso);
    setPickedSlot("");
    setAvailLoading(true);
    try {
      const end = shiftISODate(todayIso, windowDays);
      const [stRes, schRes, blocksRes, busyRes] = await Promise.all([
        supabase
          .from("stations")
          .select("id, name, is_active")
          .eq("tenant_id", booking.tenant_id)
          .eq("is_active", true)
          .order("created_at"),
        supabase
          .from("schedules")
          .select("station_id, day_of_week, start_time, end_time")
          .eq("tenant_id", booking.tenant_id),
        supabase
          .from("schedule_blocks")
          .select("id, station_id, start_date, end_date, start_time, end_time, title")
          .eq("tenant_id", booking.tenant_id)
          .lte("start_date", end)
          .gte("end_date", todayIso),
        supabase.rpc("get_busy_slots", {
          p_tenant_id: booking.tenant_id,
          p_from: todayIso,
          p_to: end,
        }),
      ]);
      setStations(stRes.data ?? []);
      setSchedules(schRes.data ?? []);
      setBlocks(blocksRes.error ? [] : blocksRes.data ?? []);
      setBusy(busyRes.data ?? []);
      if (!booking.allow_station_choice && booking.station_id) {
        setStationId(booking.station_id);
      }
    } catch {
      setError("No se pudo cargar la disponibilidad. Intentá de nuevo.");
      setMode("detail");
    } finally {
      setAvailLoading(false);
    }
  }

  const appointmentIndex = useMemo(
    () => indexAppointments(busy, Date.now(), booking?.id),
    [busy, booking?.id]
  );

  const durationMinutes = Math.max(5, Number(booking?.duration_minutes) || 30);

  const slots = useMemo(() => {
    if (!booking || mode !== "reschedule" || !pickedDate || !stationId) return [];
    return getAvailableSlots({
      dateStr: pickedDate,
      durationMinutes,
      stations,
      schedules,
      blocks,
      appointmentIndex,
      selectedStationId: stationId,
      excludeAppointmentId: booking.id,
      timeZone,
    });
  }, [
    booking,
    mode,
    pickedDate,
    stationId,
    durationMinutes,
    stations,
    schedules,
    blocks,
    appointmentIndex,
    timeZone,
  ]);

  useEffect(() => {
    if (mode !== "reschedule") return;
    if (pickedSlot && slots.includes(pickedSlot)) return;
    setPickedSlot(slots[0] || "");
  }, [mode, slots, pickedSlot]);

  async function handleReschedule(e) {
    e.preventDefault();
    if (!booking?.cancel_token || !stationId || !pickedDate || !pickedSlot) return;
    setSavingReschedule(true);
    setError(null);
    const { data, error: rpcErr } = await supabase.rpc("reschedule_booking_by_token", {
      p_token: booking.cancel_token,
      p_station_id: stationId,
      p_date: pickedDate,
      p_start_time: `${pickedSlot}:00`,
    });
    setSavingReschedule(false);
    if (rpcErr) {
      const msg = String(rpcErr.message || "");
      const key = Object.keys(RESCHEDULE_ERRORS).find((k) => msg.includes(k));
      setError(key ? RESCHEDULE_ERRORS[key] : "No se pudo reprogramar el turno.");
      return;
    }
    if (data?.id && (data.client_email || booking.client_email)) {
      supabase.functions
        .invoke("send-appointment-email", {
          body: { appointmentId: data.id, type: "reschedule" },
        })
        .catch(() => {});
    }
    setBooking(data);
    setMode("detail");
  }

  async function copyCode() {
    if (!booking?.booking_code) return;
    try {
      await navigator.clipboard.writeText(formatBookingCode(booking.booking_code));
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      /* ignore */
    }
  }

  if (loading) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-bg text-muted">
        <Spinner className="h-5 w-5" />
      </div>
    );
  }

  const showSearch = !codeParam && !tokenParam && !booking;

  return (
    <main className="mx-auto min-h-screen max-w-md space-y-5 bg-bg px-4 py-10 text-fg">
      <header className="space-y-1">
        <p className="text-[11px] font-bold uppercase tracking-[0.14em] text-muted">
          Autoservicio
        </p>
        <h1 className="text-xl font-extrabold tracking-tight">Gestionar reserva</h1>
        <p className="text-sm text-muted">
          Consultá el detalle, cancelá o reprogramá con tu código.
        </p>
      </header>

      {showSearch && (
        <form onSubmit={handleSearch} className="space-y-3 rounded-2xl border border-line bg-surface p-5">
          <label htmlFor="booking-code" className="block text-xs font-semibold text-fg">
            Código de reserva
          </label>
          <input
            id="booking-code"
            value={codeInput}
            onChange={(e) => setCodeInput(e.target.value.toUpperCase())}
            placeholder="ABC-123"
            autoComplete="off"
            spellCheck={false}
            className={`${FIELD} font-mono tracking-[0.2em]`}
          />
          {error && (
            <p role="alert" className="rounded-xl border border-bad/30 bg-bad-soft px-3 py-2 text-xs text-bad">
              {error}
            </p>
          )}
          <Button type="submit" className="w-full">
            <Search className="h-4 w-4" aria-hidden />
            Buscar turno
          </Button>
          <p className="text-center text-[11px] text-muted">
            El código aparece al confirmar la reserva y en el email/WhatsApp del local.
          </p>
        </form>
      )}

      {error && !booking && (codeParam || tokenParam) && (
        <div className="space-y-3 rounded-2xl border border-warn/40 bg-warn-soft p-5 text-center">
          <AlertTriangle className="mx-auto h-8 w-8 text-warn" aria-hidden />
          <p className="text-sm text-fg">{error}</p>
          <Link to="/gestionar" className="text-sm font-semibold text-accent-text underline">
            Probar con otro código
          </Link>
        </div>
      )}

      {booking && mode === "detail" && (
        <div className="space-y-4">
          <div className="flex items-center justify-between gap-2 rounded-2xl border border-line bg-surface px-4 py-3">
            <div>
              <p className="text-[10px] font-bold uppercase tracking-wider text-muted">
                Tu código
              </p>
              <p className="font-mono text-lg font-extrabold tracking-wider text-fg">
                {formatBookingCode(booking.booking_code)}
              </p>
            </div>
            <button
              type="button"
              onClick={copyCode}
              className="inline-flex items-center gap-1.5 rounded-xl border border-line px-3 py-2 text-xs font-bold text-fg hover:bg-bg"
            >
              <ClipboardCopy className="h-3.5 w-3.5" aria-hidden />
              {copied ? "Copiado" : "Copiar"}
            </button>
          </div>

          <BookingSummary booking={booking} />

          {cancelled || booking.status === "cancelled" ? (
            <div className="space-y-3 rounded-2xl border border-ok/30 bg-ok-soft p-5 text-center">
              <CheckCircle2 className="mx-auto h-8 w-8 text-ok" aria-hidden />
              <p className="font-semibold">Turno cancelado</p>
              <p className="text-sm text-muted">
                El horario quedó liberado. Podés reservar otro cuando quieras.
              </p>
              {booking.slug && (
                <Link to={`/${booking.slug}`}>
                  <Button className="w-full">Reservar otro turno</Button>
                </Link>
              )}
            </div>
          ) : (
            <div className="space-y-3">
              {error && (
                <p
                  role="alert"
                  className="rounded-xl border border-bad/40 bg-bad-soft px-3 py-2 text-sm"
                >
                  {error}
                </p>
              )}

              {booking.can_reschedule && (
                <Button className="w-full" onClick={startReschedule}>
                  <CalendarClock className="h-4 w-4" aria-hidden />
                  Reprogramar
                </Button>
              )}

              {booking.can_cancel && (
                <Button
                  variant="danger"
                  className="w-full"
                  disabled={cancelling}
                  onClick={() => {
                    setError(null);
                    setConfirmCancelOpen(true);
                  }}
                >
                  <XCircle className="h-4 w-4" aria-hidden />
                  Cancelar mi turno
                </Button>
              )}

              {!booking.can_cancel && !booking.can_reschedule && (
                <p className="rounded-xl border border-line bg-surface px-3 py-3 text-center text-xs text-muted">
                  Ya no se puede modificar online (faltan menos de 2 horas). Comunicate con el
                  local{booking.business_phone ? ` al ${booking.business_phone}` : ""}.
                </p>
              )}

              {(booking.can_cancel || booking.can_reschedule) && (
                <p className="text-center text-[11px] text-muted">
                  Cambios online hasta 2 horas antes del horario.
                </p>
              )}

              {booking.slug && (
                <Link
                  to={`/${booking.slug}`}
                  className="block text-center text-sm font-medium text-muted hover:text-fg"
                >
                  Ir a la agenda de {booking.business_name}
                </Link>
              )}
            </div>
          )}

          <Link to="/gestionar" className="block text-center text-xs text-muted underline">
            Consultar otro código
          </Link>
        </div>
      )}

      {booking && mode === "reschedule" && (
        <form onSubmit={handleReschedule} className="space-y-4">
          <div className="rounded-2xl border border-line bg-surface px-4 py-3 text-sm">
            <p className="font-bold text-fg">Reprogramar</p>
            <p className="mt-0.5 text-xs text-muted">
              Actual: {formatDisplayDate(booking.date)} ·{" "}
              {String(booking.start_time).slice(0, 5)} hs
            </p>
          </div>

          {availLoading ? (
            <div className="flex justify-center py-10 text-muted">
              <Spinner className="h-5 w-5" />
            </div>
          ) : (
            <>
              {(booking.allow_station_choice || stations.length > 1) && (
                <div>
                  <label htmlFor="mb-station" className="mb-1.5 block text-xs font-semibold">
                    Puesto
                  </label>
                  <select
                    id="mb-station"
                    value={stationId}
                    onChange={(e) => setStationId(e.target.value)}
                    className={FIELD}
                    disabled={savingReschedule}
                  >
                    {stations.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.name}
                      </option>
                    ))}
                  </select>
                </div>
              )}

              <div>
                <p className="mb-2 text-xs font-semibold">Nueva fecha</p>
                <div className="flex gap-2 overflow-x-auto pb-1">
                  {days.map((d) => {
                    const active = pickedDate === d.iso;
                    return (
                      <button
                        key={d.iso}
                        type="button"
                        onClick={() => setPickedDate(d.iso)}
                        disabled={savingReschedule}
                        className={`min-w-[4.25rem] shrink-0 rounded-xl border px-2 py-2 text-center ${
                          active
                            ? "border-accent bg-accent text-accent-fg"
                            : "border-line bg-surface text-fg"
                        }`}
                      >
                        <span className="block text-[10px] font-bold uppercase opacity-80">
                          {d.weekday}
                        </span>
                        <span className="text-sm font-extrabold">{d.day}</span>
                      </button>
                    );
                  })}
                </div>
              </div>

              <div>
                <p className="mb-2 text-xs font-semibold">Horario</p>
                {slots.length === 0 ? (
                  <p className="rounded-xl border border-dashed border-line px-3 py-4 text-center text-xs text-muted">
                    No hay huecos libres ese día.
                  </p>
                ) : (
                  <div className="grid grid-cols-3 gap-2 sm:grid-cols-4">
                    {slots.map((slot) => {
                      const active = pickedSlot === slot;
                      return (
                        <button
                          key={slot}
                          type="button"
                          onClick={() => setPickedSlot(slot)}
                          disabled={savingReschedule}
                          className={`min-h-10 rounded-xl border text-sm font-bold tabular-nums ${
                            active
                              ? "border-accent bg-accent text-accent-fg"
                              : "border-line bg-surface text-fg"
                          }`}
                        >
                          {slot}
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>
            </>
          )}

          {error && (
            <p role="alert" className="rounded-xl border border-bad/40 bg-bad-soft px-3 py-2 text-sm">
              {error}
            </p>
          )}

          <div className="flex gap-2">
            <Button
              type="button"
              variant="secondary"
              className="flex-1"
              disabled={savingReschedule}
              onClick={() => {
                setMode("detail");
                setError(null);
              }}
            >
              Volver
            </Button>
            <Button
              type="submit"
              className="flex-1"
              disabled={savingReschedule || availLoading || !pickedSlot || slots.length === 0}
            >
              {savingReschedule ? "Guardando…" : "Confirmar cambio"}
            </Button>
          </div>
        </form>
      )}

      <ConfirmDialog
        open={confirmCancelOpen}
        loading={cancelling}
        danger
        title="¿Cancelar tu turno?"
        description={
          hasPaidDeposit(booking)
            ? `Si cancelás, es probable que pierdas la seña${
                money(booking?.deposit_amount)
                  ? ` de ${money(booking.deposit_amount)}`
                  : ""
              }. La devolución depende de la política del local.`
            : "Esta acción libera el horario y no se puede deshacer desde acá."
        }
        confirmLabel="Sí, cancelar"
        cancelLabel="Conservar turno"
        onConfirm={handleCancel}
        onCancel={() => {
          if (!cancelling) setConfirmCancelOpen(false);
        }}
      />
    </main>
  );
}
