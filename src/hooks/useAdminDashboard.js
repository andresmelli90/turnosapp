import { useCallback, useEffect, useRef, useState } from "react";
import { supabase } from "../lib/supabase";

const SELECT =
  "id, tenant_id, station_id, service_id, client_name, client_phone, client_email, custom_fields, date, start_time, end_time, status, payment_status, deposit_amount, deposit_method, transfer_reported_at, transfer_reference, expires_at, reminder_sent, email_reminder_sent_at, cancel_token, booking_code, services(name, duration_minutes, price)";

const TENANT_SELECT =
  "id, business_name, slug, phone, timezone, allow_station_choice, require_deposit, default_deposit_amount, booking_window_days, subscription_plan, subscription_status, logo_url, address, notify_email, ask_client_email, require_client_email, ask_client_phone, require_client_phone, alias_transfer_enabled, transfer_alias, mp_connected_at";

const STATION_SELECT = "id, name, is_active, created_at";
const SERVICE_SELECT =
  "id, name, duration_minutes, price, is_active, require_deposit, deposit_amount";
const SCHEDULE_SELECT = "id, station_id, day_of_week, start_time, end_time";

/** Una seña vencida ya liberó el horario: no debe mostrarse como turno activo. */
function isLive(appt, nowMs = Date.now()) {
  if (appt.status === "pending_payment" && appt.expires_at) {
    // Transferencia ya informada: el local debe confirmarla (no ocultar el turno).
    if (appt.transfer_reported_at) return true;
    return Date.parse(appt.expires_at) > nowMs;
  }
  return true;
}

function inRange(dateStr, from, to) {
  if (!dateStr) return false;
  return dateStr >= from && dateStr <= to;
}

const MANUAL_ERRORS = {
  slot_taken: "Ese puesto ya tiene un turno que se superpone con ese horario.",
  outside_schedule: "Ese horario está fuera de la atención del puesto.",
  slot_in_past: "Ese horario ya pasó.",
  date_in_past: "No se pueden agendar turnos en fechas pasadas.",
  invalid_name: "Revisá el nombre del cliente (2 a 80 caracteres).",
  invalid_phone: "Revisá el número de WhatsApp.",
  invalid_email: "Revisá el email del cliente.",
  invalid_custom_field: "Completá los campos adicionales del cliente.",
  station_not_found: "El puesto elegido no está disponible.",
  service_not_found: "El servicio elegido no está disponible.",
  appointment_not_found: "No encontramos ese turno.",
  appointment_cancelled: "Ese turno ya está cancelado.",
  schedule_blocked: "Ese horario está bloqueado (feriado o cierre especial).",
  forbidden: "No tenés permiso para agendar en este comercio.",
};

function mapRpcError(rpcErr, fallback) {
  const msg = String(rpcErr?.message || "");
  const key = Object.keys(MANUAL_ERRORS).find((k) => msg.includes(k));
  return new Error(key ? MANUAL_ERRORS[key] : fallback);
}

/**
 * @param {string} selectedDate
 * @param {{ onRealtimeAppointment?: Function, dateFrom?: string, dateTo?: string }} [options]
 * dateFrom/dateTo: si se pasan, carga el rango (semana/mes). Si no, solo selectedDate.
 */
export function useAdminDashboard(
  selectedDate,
  { onRealtimeAppointment, dateFrom, dateTo } = {}
) {
  const [loading, setLoading] = useState(true);
  const [loadingAppointments, setLoadingAppointments] = useState(false);
  const [error, setError] = useState(null);
  const [tenant, setTenant] = useState(null);
  const [stations, setStations] = useState([]);
  const [services, setServices] = useState([]);
  const [schedules, setSchedules] = useState([]);
  const [schedulesCount, setSchedulesCount] = useState(0);
  const [scheduleBlocks, setScheduleBlocks] = useState([]);
  const [appointments, setAppointments] = useState([]);
  const [pendingTransferConfirmations, setPendingTransferConfirmations] = useState([]);
  const [clientFields, setClientFields] = useState([]);

  const rangeFrom = dateFrom || selectedDate;
  const rangeTo = dateTo || selectedDate;

  const rangeRef = useRef({ from: rangeFrom, to: rangeTo, selected: selectedDate });
  const onRealtimeRef = useRef(onRealtimeAppointment);
  /** Ids creados desde el panel: no disparar “nuevo turno” por el eco de Realtime. */
  const ignoreRealtimeIdsRef = useRef(new Set());

  useEffect(() => {
    rangeRef.current = { from: rangeFrom, to: rangeTo, selected: selectedDate };
  }, [rangeFrom, rangeTo, selectedDate]);
  useEffect(() => {
    onRealtimeRef.current = onRealtimeAppointment;
  }, [onRealtimeAppointment]);

  const loadBaseData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const {
        data: { user },
        error: authErr,
      } = await supabase.auth.getUser();
      if (authErr || !user) throw new Error("Sesión no iniciada.");

      let tenantData = null;
      const owned = await supabase
        .from("tenants")
        .select(TENANT_SELECT)
        .eq("user_id", user.id)
        .maybeSingle();
      if (owned.data) {
        tenantData = owned.data;
      } else {
        const { data: membership } = await supabase
          .from("tenant_members")
          .select("tenant_id")
          .eq("user_id", user.id)
          .limit(1)
          .maybeSingle();
        if (membership?.tenant_id) {
          const memTenant = await supabase
            .from("tenants")
            .select(TENANT_SELECT)
            .eq("id", membership.tenant_id)
            .single();
          tenantData = memTenant.data;
        }
      }

      if (!tenantData) throw new Error("No se encontró un comercio asociado a esta cuenta.");

      const [stRes, srvRes, schRes, fieldsRes, blocksRes] = await Promise.all([
        supabase
          .from("stations")
          .select(STATION_SELECT)
          .eq("tenant_id", tenantData.id)
          .eq("is_active", true)
          .order("created_at"),
        supabase
          .from("services")
          .select(SERVICE_SELECT)
          .eq("tenant_id", tenantData.id)
          .eq("is_active", true)
          .order("name"),
        supabase
          .from("schedules")
          .select(SCHEDULE_SELECT)
          .eq("tenant_id", tenantData.id),
        supabase
          .from("client_form_fields")
          .select("id, field_key, label, field_type, required, options, sort_order, is_active")
          .eq("tenant_id", tenantData.id)
          .order("sort_order"),
        supabase
          .from("schedule_blocks")
          .select(
            "id, tenant_id, station_id, start_date, end_date, start_time, end_time, title"
          )
          .eq("tenant_id", tenantData.id)
          .order("start_date"),
      ]);
      if (stRes.error) throw new Error("No se pudieron cargar los puestos.");
      if (srvRes.error) throw new Error("No se pudieron cargar los servicios.");
      if (schRes.error) throw new Error("No se pudieron cargar los horarios.");

      setTenant(tenantData);
      setStations(stRes.data ?? []);
      setServices(srvRes.data ?? []);
      setSchedules(schRes.data ?? []);
      setSchedulesCount((schRes.data ?? []).length);
      setScheduleBlocks(blocksRes.error ? [] : blocksRes.data ?? []);
      setClientFields(fieldsRes.data ?? []);
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadBaseData();
  }, [loadBaseData]);

  const fetchAppointments = useCallback(async (tenantId, from, to) => {
    const { data, error: appErr } = await supabase
      .from("appointments")
      .select(SELECT)
      .eq("tenant_id", tenantId)
      .gte("date", from)
      .lte("date", to)
      .neq("status", "cancelled")
      .order("date")
      .order("start_time");
    if (appErr) throw new Error("No se pudieron cargar los turnos.");
    return (data ?? []).filter((a) => isLive(a));
  }, []);

  const fetchPendingTransfers = useCallback(async (tenantId) => {
    const { data, error: appErr } = await supabase
      .from("appointments")
      .select(SELECT)
      .eq("tenant_id", tenantId)
      .eq("status", "pending_payment")
      .eq("payment_status", "pending")
      .eq("deposit_method", "alias")
      .not("transfer_reported_at", "is", null)
      .order("transfer_reported_at", { ascending: false });
    if (appErr) throw new Error("No se pudieron cargar las señas por confirmar.");
    return data ?? [];
  }, []);

  const refreshPendingTransfers = useCallback(async () => {
    if (!tenant?.id) return;
    try {
      setPendingTransferConfirmations(await fetchPendingTransfers(tenant.id));
    } catch {
      /* se reintenta en el próximo evento */
    }
  }, [tenant?.id, fetchPendingTransfers]);

  useEffect(() => {
    if (!tenant?.id || !rangeFrom || !rangeTo) return;
    let active = true;
    setLoadingAppointments(true);
    Promise.all([
      fetchAppointments(tenant.id, rangeFrom, rangeTo),
      fetchPendingTransfers(tenant.id),
    ])
      .then(([rows, pending]) => {
        if (active) {
          setAppointments(rows);
          setPendingTransferConfirmations(pending);
          setError(null);
        }
      })
      .catch((e) => active && setError(e.message))
      .finally(() => active && setLoadingAppointments(false));
    return () => {
      active = false;
    };
  }, [tenant?.id, rangeFrom, rangeTo, fetchAppointments, fetchPendingTransfers]);

  // Realtime: avisos + refetch si el cambio afecta el rango visible
  useEffect(() => {
    if (!tenant?.id) return;
    let timer;
    let pendingTimer;
    const channel = supabase
      .channel(`appointments-${tenant.id}`)
      .on(
        "postgres_changes",
        {
          event: "*",
          schema: "public",
          table: "appointments",
          filter: `tenant_id=eq.${tenant.id}`,
        },
        (payload) => {
          const row = payload.new;
          const id = row?.id;
          const old = payload.old;

          if (payload.eventType === "INSERT" && row && id) {
            if (ignoreRealtimeIdsRef.current.has(id)) {
              ignoreRealtimeIdsRef.current.delete(id);
            } else if (
              row.status === "confirmed" ||
              row.status === "pending_payment"
            ) {
              onRealtimeRef.current?.({ type: "created", appointment: row });
            }
          }

          if (
            payload.eventType === "UPDATE" &&
            row &&
            old?.payment_status === "pending" &&
            row.payment_status === "paid"
          ) {
            if (!ignoreRealtimeIdsRef.current.has(id)) {
              onRealtimeRef.current?.({ type: "paid", appointment: row });
            }
          }

          if (
            payload.eventType === "UPDATE" &&
            row &&
            !old?.transfer_reported_at &&
            row.transfer_reported_at &&
            row.payment_status === "pending"
          ) {
            if (!ignoreRealtimeIdsRef.current.has(id)) {
              onRealtimeRef.current?.({ type: "transfer_claimed", appointment: row });
            }
          }

          if (
            payload.eventType === "UPDATE" &&
            row &&
            row.status === "cancelled" &&
            old?.status &&
            old.status !== "cancelled"
          ) {
            if (ignoreRealtimeIdsRef.current.has(id)) {
              ignoreRealtimeIdsRef.current.delete(id);
            } else {
              onRealtimeRef.current?.({ type: "cancelled", appointment: row });
            }
          }

          if (
            payload.eventType === "UPDATE" &&
            row &&
            row.status !== "cancelled" &&
            old?.status &&
            old.status !== "cancelled" &&
            (old.date !== row.date ||
              String(old.start_time || "").slice(0, 5) !==
                String(row.start_time || "").slice(0, 5) ||
              old.station_id !== row.station_id)
          ) {
            if (ignoreRealtimeIdsRef.current.has(id)) {
              ignoreRealtimeIdsRef.current.delete(id);
            } else {
              onRealtimeRef.current?.({ type: "rescheduled", appointment: row });
            }
          }

          const affectsPendingTransfers =
            payload.eventType === "DELETE" ||
            row?.deposit_method === "alias" ||
            old?.deposit_method === "alias" ||
            Boolean(row?.transfer_reported_at) ||
            Boolean(old?.transfer_reported_at) ||
            (old?.payment_status === "pending" && row?.payment_status === "paid");

          if (affectsPendingTransfers) {
            clearTimeout(pendingTimer);
            pendingTimer = setTimeout(() => {
              fetchPendingTransfers(tenant.id)
                .then(setPendingTransferConfirmations)
                .catch(() => {});
            }, 200);
          }

          const changedDate = row?.date || old?.date;
          const { from, to } = rangeRef.current;
          if (changedDate && !inRange(changedDate, from, to)) return;
          clearTimeout(timer);
          timer = setTimeout(() => {
            const r = rangeRef.current;
            fetchAppointments(tenant.id, r.from, r.to)
              .then(setAppointments)
              .catch(() => {});
          }, 250);
        }
      )
      .subscribe();
    return () => {
      clearTimeout(timer);
      clearTimeout(pendingTimer);
      supabase.removeChannel(channel);
    };
  }, [tenant?.id, fetchAppointments, fetchPendingTransfers]);

  const reloadAppointments = useCallback(async () => {
    if (!tenant?.id) return;
    const r = rangeRef.current;
    const [rows, pending] = await Promise.all([
      fetchAppointments(tenant.id, r.from, r.to),
      fetchPendingTransfers(tenant.id),
    ]);
    setAppointments(rows);
    setPendingTransferConfirmations(pending);
  }, [tenant?.id, fetchAppointments, fetchPendingTransfers]);

  async function markDepositPaid(appointmentId) {
    const { data, error: rpcErr } = await supabase.rpc("confirm_deposit_transfer", {
      p_appointment_id: appointmentId,
    });
    if (rpcErr) {
      // Fallback por si la migración aún no corrió: update directo
      const { error: payErr } = await supabase
        .from("appointments")
        .update({ payment_status: "paid", status: "confirmed", expires_at: null })
        .eq("id", appointmentId);
      if (payErr) throw new Error("No se pudo marcar la seña como paga.");
    }
    setAppointments((prev) =>
      prev.map((a) =>
        a.id === appointmentId
          ? {
              ...a,
              payment_status: "paid",
              status: "confirmed",
              expires_at: null,
              ...(data?.deposit_method ? { deposit_method: data.deposit_method } : {}),
            }
          : a
      )
    );
    setPendingTransferConfirmations((prev) => prev.filter((a) => a.id !== appointmentId));
  }

  async function markRefundDone(appointmentId) {
    const { error: rpcErr } = await supabase.rpc("mark_refund_done", {
      p_appointment_id: appointmentId,
    });
    if (rpcErr) throw new Error("No se pudo marcar la devolución como hecha.");
    setAppointments((prev) => prev.filter((a) => a.id !== appointmentId));
  }

  async function cancelAppointment(appointmentId) {
    ignoreRealtimeIdsRef.current.add(appointmentId);
    const { error: cancelErr } = await supabase
      .from("appointments")
      .update({ status: "cancelled" })
      .eq("id", appointmentId);
    if (cancelErr) {
      ignoreRealtimeIdsRef.current.delete(appointmentId);
      throw new Error("No se pudo cancelar el turno.");
    }
    setAppointments((prev) => prev.filter((a) => a.id !== appointmentId));
    setPendingTransferConfirmations((prev) => prev.filter((a) => a.id !== appointmentId));
  }

  /** Cancela todos los turnos activos de una fecha. Devuelve las filas canceladas (para avisar por email). */
  async function cancelDayAppointments(date) {
    if (!tenant?.id) throw new Error("No se encontró el comercio activo.");
    const toCancel = appointments.filter((a) => a.date === date);
    if (toCancel.length === 0) return [];

    const ids = toCancel.map((a) => a.id);
    ids.forEach((id) => ignoreRealtimeIdsRef.current.add(id));
    const { error: cancelErr } = await supabase
      .from("appointments")
      .update({ status: "cancelled" })
      .eq("tenant_id", tenant.id)
      .eq("date", date)
      .neq("status", "cancelled")
      .in("id", ids);
    if (cancelErr) {
      ids.forEach((id) => ignoreRealtimeIdsRef.current.delete(id));
      throw new Error("No se pudieron cancelar los turnos del día.");
    }

    setAppointments((prev) => prev.filter((a) => a.date !== date));
    setPendingTransferConfirmations((prev) => prev.filter((a) => a.date !== date));
    return toCancel;
  }

  async function markReminderSent(appointmentId) {
    const { error: updateErr } = await supabase
      .from("appointments")
      .update({ reminder_sent: true })
      .eq("id", appointmentId);
    if (!updateErr) {
      setAppointments((prev) =>
        prev.map((a) => (a.id === appointmentId ? { ...a, reminder_sent: true } : a))
      );
    }
  }

  /** Actualiza UI local tras enviar recordatorio por email (la Edge Function ya persiste el timestamp). */
  function markEmailReminderSent(appointmentId, sentAt = new Date().toISOString()) {
    setAppointments((prev) =>
      prev.map((a) =>
        a.id === appointmentId ? { ...a, email_reminder_sent_at: sentAt } : a
      )
    );
  }

  async function createManualAppointment(payload) {
    if (!tenant?.id) throw new Error("No se encontró el comercio activo.");

    const { data, error: rpcErr } = await supabase.rpc("create_manual_booking", {
      p_station_id: payload.station_id,
      p_service_id: payload.service_id,
      p_date: payload.date,
      p_start_time: payload.start_time,
      p_client_name: payload.client_name,
      p_client_phone: payload.client_phone || "",
      p_client_email: payload.client_email || null,
      p_custom_fields: payload.custom_fields || {},
    });

    if (rpcErr) {
      throw mapRpcError(rpcErr, "No se pudo agendar el turno manual.");
    }

    const service = services.find((s) => s.id === payload.service_id);
    const row = {
      ...data,
      services: service
        ? {
            name: service.name,
            duration_minutes: service.duration_minutes,
            price: service.price,
          }
        : null,
    };

    if (data?.id) ignoreRealtimeIdsRef.current.add(data.id);

    const { from, to } = rangeRef.current;
    if (data.date && inRange(data.date, from, to)) {
      setAppointments((prev) =>
        [...prev, row].sort((a, b) =>
          a.date === b.date
            ? a.start_time.localeCompare(b.start_time)
            : a.date.localeCompare(b.date)
        )
      );
    }
    return row;
  }

  async function rescheduleAppointment({
    appointmentId,
    station_id,
    date,
    start_time,
  }) {
    if (!tenant?.id) throw new Error("No se encontró el comercio activo.");
    if (!appointmentId) throw new Error("Falta el turno a reprogramar.");

    ignoreRealtimeIdsRef.current.add(appointmentId);
    const { data, error: rpcErr } = await supabase.rpc("reschedule_appointment", {
      p_appointment_id: appointmentId,
      p_station_id: station_id,
      p_date: date,
      p_start_time: start_time,
    });

    if (rpcErr) {
      ignoreRealtimeIdsRef.current.delete(appointmentId);
      throw mapRpcError(rpcErr, "No se pudo reprogramar el turno.");
    }

    setAppointments((prev) => {
      const existing = prev.find((a) => a.id === appointmentId);
      if (!existing) return prev;

      const normalizeTime = (value, fallback) => {
        if (typeof value !== "string" || !value) return fallback;
        return value.length === 5 ? `${value}:00` : value;
      };

      const nextRow = {
        ...existing,
        station_id: data.station_id,
        date: data.date,
        start_time: normalizeTime(data.start_time, existing.start_time),
        end_time: normalizeTime(data.end_time, existing.end_time),
        reminder_sent: false,
        email_reminder_sent_at: null,
      };

      // Mantener el turno en memoria para que la UI no lo pierda al cambiar de día;
      // el fetch del nuevo rango lo acomoda después.
      return [...prev.filter((a) => a.id !== appointmentId), nextRow].sort((a, b) =>
        a.date === b.date
          ? a.start_time.localeCompare(b.start_time)
          : a.date.localeCompare(b.date)
      );
    });

    setPendingTransferConfirmations((prev) =>
      prev.map((a) =>
        a.id === appointmentId
          ? {
              ...a,
              station_id: data.station_id,
              date: data.date,
              start_time:
                typeof data.start_time === "string"
                  ? data.start_time.length === 5
                    ? `${data.start_time}:00`
                    : data.start_time
                  : a.start_time,
              end_time:
                typeof data.end_time === "string"
                  ? data.end_time.length === 5
                    ? `${data.end_time}:00`
                    : data.end_time
                  : a.end_time,
            }
          : a
      )
    );

    return data;
  }

  return {
    loading,
    loadingAppointments,
    error,
    tenant,
    stations,
    services,
    schedules,
    schedulesCount,
    scheduleBlocks,
    appointments,
    pendingTransferConfirmations,
    clientFields,
    setStations,
    cancelAppointment,
    cancelDayAppointments,
    markReminderSent,
    markEmailReminderSent,
    markDepositPaid,
    markRefundDone,
    createManualAppointment,
    rescheduleAppointment,
    refreshPendingTransfers,
    reload: reloadAppointments,
    retry: loadBaseData,
  };
}
