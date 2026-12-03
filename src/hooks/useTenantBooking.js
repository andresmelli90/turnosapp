import { useCallback, useEffect, useRef, useState } from "react";
import { supabase } from "../lib/supabase";
import { DEFAULT_TIMEZONE, nowInTimezone, shiftISODate } from "../lib/dates";

export const BOOKING_WINDOW_DAYS = 14;
const REFRESH_MS = 60_000;

const BOOKING_ERRORS = {
  slot_taken: "Ese horario acaba de ser reservado por otra persona. Elegí otro.",
  outside_schedule: "Ese horario ya no está disponible. Elegí otro.",
  schedule_blocked: "Ese día o franja está cerrado (feriado o bloqueo).",
  slot_in_past: "Ese horario ya pasó. Elegí uno más tarde.",
  date_out_of_range: "La fecha elegida no está disponible para reservar.",
  invalid_name: "Revisá tu nombre (entre 2 y 80 caracteres).",
  invalid_phone: "Revisá tu número de WhatsApp (o dejalo vacío).",
  invalid_custom_field: "Completá los campos adicionales del formulario.",
  invalid_email: "Revisá tu email.",
  too_many_bookings:
    "Ya tenés varios turnos activos con este número. Comunicate con el local para agendar más.",
  service_not_found: "El servicio elegido ya no está disponible.",
  station_not_found: "El profesional elegido ya no está disponible.",
  tenant_not_found: "Este comercio no está disponible por el momento.",
  deposit_method_required: "Elegí cómo querés pagar la seña.",
  deposit_method_unavailable: "Ese medio de pago no está disponible. Elegí otro.",
  deposit_unavailable:
    "El local pide seña pero todavía no configuró un medio de pago. Escribile al local.",
};

function friendlyBookingError(err) {
  const msg = String(err?.message ?? "");
  const key = Object.keys(BOOKING_ERRORS).find((k) => msg.includes(k));
  return key
    ? { key, message: BOOKING_ERRORS[key] }
    : { key: "unknown", message: "No se pudo confirmar el turno. Intentá nuevamente." };
}

export function useTenantBooking(slug) {
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [tenant, setTenant] = useState(null);
  const [stations, setStations] = useState([]);
  const [services, setServices] = useState([]);
  const [schedules, setSchedules] = useState([]);
  const [scheduleBlocks, setScheduleBlocks] = useState([]);
  const [appointments, setAppointments] = useState([]);
  const [clientFields, setClientFields] = useState([]);
  const tenantRef = useRef(null);

  const windowDays = Math.min(
    60,
    Math.max(7, Number(tenant?.booking_window_days) || BOOKING_WINDOW_DAYS)
  );

  const fetchBusy = useCallback(async (tenantRow) => {
    const tz = tenantRow.timezone || DEFAULT_TIMEZONE;
    const today = nowInTimezone(tz).dateStr;
    const days = Math.min(
      60,
      Math.max(7, Number(tenantRow.booking_window_days) || BOOKING_WINDOW_DAYS)
    );
    const { data, error: busyErr } = await supabase.rpc("get_busy_slots", {
      p_tenant_id: tenantRow.id,
      p_from: today,
      p_to: shiftISODate(today, days),
    });
    if (busyErr) throw busyErr;
    return data ?? [];
  }, []);

  const loadData = useCallback(async () => {
    if (!slug) return;
    setLoading(true);
    setError(null);
    try {
      const { data: tenantData, error: tenantErr } = await supabase
        .from("tenants_public")
        .select(
          "id, business_name, slug, phone, allow_station_choice, require_deposit, default_deposit_amount, timezone, booking_window_days, logo_url, address, ask_client_email, require_client_email, ask_client_phone, require_client_phone, alias_transfer_enabled, transfer_alias, transfer_holder_name, transfer_cuit, transfer_notes, deposit_mp_available"
        )
        .eq("slug", slug.toLowerCase())
        .maybeSingle();

      if (tenantErr) {
        throw new Error("No pudimos cargar la agenda. Revisá tu conexión e intentá de nuevo.");
      }
      if (!tenantData) {
        throw new Error("No encontramos este comercio. Verificá que el enlace sea correcto.");
      }

      const today = nowInTimezone(tenantData.timezone || DEFAULT_TIMEZONE).dateStr;
      const days = Math.min(
        60,
        Math.max(7, Number(tenantData.booking_window_days) || BOOKING_WINDOW_DAYS)
      );
      const windowEnd = shiftISODate(today, days);

      const [stRes, srvRes, schRes, busy, fieldsRes, blocksRes] = await Promise.all([
        supabase
          .from("stations")
          .select("id, name, is_active")
          .eq("tenant_id", tenantData.id)
          .eq("is_active", true)
          .order("created_at"),
        supabase
          .from("services")
          .select("id, name, duration_minutes, price, require_deposit, deposit_amount")
          .eq("tenant_id", tenantData.id)
          .eq("is_active", true)
          .order("created_at"),
        supabase
          .from("schedules")
          .select("station_id, day_of_week, start_time, end_time")
          .eq("tenant_id", tenantData.id),
        fetchBusy(tenantData),
        supabase
          .from("client_form_fields")
          .select("id, field_key, label, field_type, required, options, sort_order")
          .eq("tenant_id", tenantData.id)
          .eq("is_active", true)
          .order("sort_order"),
        supabase
          .from("schedule_blocks")
          .select("id, station_id, start_date, end_date, start_time, end_time, title")
          .eq("tenant_id", tenantData.id)
          .lte("start_date", windowEnd)
          .gte("end_date", today),
      ]);

      if (stRes.error || srvRes.error || schRes.error) {
        throw new Error("No pudimos cargar la agenda. Intentá de nuevo en unos segundos.");
      }

      tenantRef.current = tenantData;
      setTenant(tenantData);
      setStations(stRes.data ?? []);
      setServices(srvRes.data ?? []);
      setSchedules(schRes.data ?? []);
      setScheduleBlocks(blocksRes.error ? [] : blocksRes.data ?? []);
      setAppointments(busy);
      setClientFields(fieldsRes.data ?? []);
    } catch (err) {
      setError(err.message || "Ocurrió un error inesperado.");
    } finally {
      setLoading(false);
    }
  }, [slug, fetchBusy]);

  const refreshBusy = useCallback(async () => {
    if (!tenantRef.current) return;
    try {
      setAppointments(await fetchBusy(tenantRef.current));
    } catch {
      /* se reintenta en el próximo ciclo */
    }
  }, [fetchBusy]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  // Poll liviano + realtime para liberar slots más rápido
  useEffect(() => {
    if (!tenant) return;
    const timer = setInterval(() => {
      if (document.visibilityState === "visible") refreshBusy();
    }, REFRESH_MS);
    const onVisible = () => document.visibilityState === "visible" && refreshBusy();
    document.addEventListener("visibilitychange", onVisible);

    let debounce;
    const channel = supabase
      .channel(`public-busy-${tenant.id}`)
      .on(
        "postgres_changes",
        {
          event: "*",
          schema: "public",
          table: "appointments",
          filter: `tenant_id=eq.${tenant.id}`,
        },
        () => {
          clearTimeout(debounce);
          debounce = setTimeout(refreshBusy, 300);
        }
      )
      .subscribe();

    return () => {
      clearInterval(timer);
      clearTimeout(debounce);
      document.removeEventListener("visibilitychange", onVisible);
      supabase.removeChannel(channel);
    };
  }, [tenant, refreshBusy]);

  async function createBooking({
    serviceId,
    stationId,
    date,
    startTime,
    clientName,
    clientPhone,
    clientEmail,
    customFields = {},
    depositMethod = null,
  }) {
    const { data, error: rpcErr } = await supabase.rpc("create_public_booking", {
      p_tenant_id: tenant.id,
      p_service_id: serviceId,
      p_station_id: stationId ?? null,
      p_date: date,
      p_start_time: `${startTime.slice(0, 5)}:00`,
      p_client_name: clientName,
      p_client_phone: clientPhone,
      p_client_email: clientEmail?.trim() || null,
      p_custom_fields: customFields,
      p_deposit_method: depositMethod || null,
    });

    if (rpcErr) {
      const friendly = friendlyBookingError(rpcErr);
      if (friendly.key === "slot_taken" || friendly.key === "outside_schedule") {
        await refreshBusy();
      }
      const e = new Error(friendly.message);
      e.code = friendly.key;
      throw e;
    }

    await refreshBusy();

    // Enriquecer con booking_code (lo asigna el trigger al insertar).
    if (data?.cancel_token && !data.booking_code) {
      const { data: detail } = await supabase.rpc("get_booking_by_token", {
        p_token: data.cancel_token,
      });
      if (detail?.booking_code) {
        return { ...data, booking_code: detail.booking_code };
      }
    }
    return data;
  }

  return {
    loading,
    error,
    tenant,
    stations,
    services,
    schedules,
    scheduleBlocks,
    appointments,
    clientFields,
    windowDays,
    createBooking,
    refresh: loadData,
    refreshBusy,
  };
}
