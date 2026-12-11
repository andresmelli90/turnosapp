import { useCallback, useEffect, useMemo, useState } from "react";
import { Link, Navigate, useNavigate, useParams, useSearchParams } from "react-router-dom";
import { AlertTriangle, ArrowLeft } from "lucide-react";
import { supabase } from "../../lib/supabase";
import { useTenantBooking } from "../../hooks/useTenantBooking";
import { getAvailableSlots, indexAppointments } from "../../utils/availability";
import { resolveDepositMethods, resolveServiceDeposit } from "../../utils/deposit";
import { DEFAULT_TIMEZONE, getNextDays, formatLongDate } from "../../lib/dates";
import { isValidEmail, isValidPhone } from "../../lib/format";
import {
  emptyCustomValues,
  serializeCustomValues,
  validateCustomValues,
} from "../../components/booking/CustomFieldsInputs";
import { StepSection } from "../../components/booking/StepSection";
import { ServiceSelector } from "../../components/booking/ServiceSelector";
import { StationSelector } from "../../components/booking/StationSelector";
import { DateStripPicker } from "../../components/booking/DateStripPicker";
import { TimeSlotGrid } from "../../components/booking/TimeSlotGrid";
import { ClientForm } from "../../components/booking/ClientForm";
import { DepositMethodPicker } from "../../components/booking/DepositMethodPicker";
import { BookingSummaryBar } from "../../components/booking/BookingSummaryBar";
import { BookingSuccess } from "../../components/booking/BookingSuccess";
import { BookingSkeleton } from "../../components/ui/Skeleton";
import { initials, whatsappUrl } from "../../lib/format";
import { usePublicLightTheme } from "../../hooks/usePublicLightTheme";
import { PoweredByNiva } from "../../components/PoweredByNiva";

const CLIENT_KEY = "turnero_client";

function loadSavedClient() {
  try { return JSON.parse(localStorage.getItem(CLIENT_KEY)) ?? {}; } catch { return {}; }
}
function saveClient(data) {
  try { localStorage.setItem(CLIENT_KEY, JSON.stringify(data)); } catch { /* storage bloqueado */ }
}
function forgetClient() {
  try { localStorage.removeItem(CLIENT_KEY); } catch { /* noop */ }
}

export function PublicBookingPage() {
  usePublicLightTheme();
  const { slug } = useParams();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();

  // Retornos viejos de MP (?payment=) → página dedicada /pago
  const legacyPayment = searchParams.get("payment");
  const legacyAppt =
    searchParams.get("appointmentId") ?? searchParams.get("external_reference");
  const fromDirectory = searchParams.get("from") === "negocios";

  const {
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
    refresh,
  } = useTenantBooking(slug);

  const timeZone = tenant?.timezone || DEFAULT_TIMEZONE;
  const days = useMemo(() => getNextDays(windowDays, timeZone), [windowDays, timeZone]);

  const saved = useMemo(loadSavedClient, []);
  const [selectedServiceId, setSelectedServiceId] = useState(null);
  const [selectedStationId, setSelectedStationId] = useState(null);
  const [pickedDate, setPickedDate] = useState(null);
  const [selectedSlot, setSelectedSlot] = useState(null);
  const [clientName, setClientName] = useState(saved.name ?? "");
  const [clientPhone, setClientPhone] = useState(saved.phone ?? "");
  const [clientEmail, setClientEmail] = useState(saved.email ?? "");
  const [customValues, setCustomValues] = useState({});
  const [remember, setRemember] = useState(true);
  const [showErrors, setShowErrors] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState(null);
  const [pendingPaymentId, setPendingPaymentId] = useState(null);
  const [depositMethod, setDepositMethod] = useState(null);
  const [confirmed, setConfirmed] = useState(null);

  useEffect(() => {
    setCustomValues(emptyCustomValues(clientFields));
  }, [clientFields]);

  useEffect(() => {
    if (!tenant?.business_name) return;
    document.title = `Reservá turno · ${tenant.business_name}`;
    const desc = `Reservá online en ${tenant.business_name}${tenant.address ? ` · ${tenant.address}` : ""}.`;
    let meta = document.querySelector('meta[name="description"]');
    if (!meta) {
      meta = document.createElement("meta");
      meta.name = "description";
      document.head.appendChild(meta);
    }
    meta.content = desc;

    const upsertOg = (property, content) => {
      let el = document.querySelector(`meta[property="${property}"]`);
      if (!el) {
        el = document.createElement("meta");
        el.setAttribute("property", property);
        document.head.appendChild(el);
      }
      el.content = content;
    };
    upsertOg("og:title", document.title);
    upsertOg("og:description", desc);
    if (tenant.logo_url) upsertOg("og:image", tenant.logo_url);
  }, [tenant]);

  // Con un único servicio no hay nada que elegir.
  const effectiveServiceId = selectedServiceId ?? (services.length === 1 ? services[0].id : null);
  const selectedService = useMemo(() => services.find((s) => s.id === effectiveServiceId) ?? null, [services, effectiveServiceId]);
  const deposit = useMemo(() => resolveServiceDeposit(tenant, selectedService), [tenant, selectedService]);
  const depositMethods = useMemo(() => resolveDepositMethods(tenant), [tenant]);
  const effectiveDepositMethod = depositMethods.only || depositMethod;
  const showStationPicker = Boolean(tenant?.allow_station_choice) && stations.length > 1;

  useEffect(() => {
    if (!deposit.required) {
      setDepositMethod(null);
      return;
    }
    if (depositMethods.only) setDepositMethod(depositMethods.only);
  }, [deposit.required, depositMethods.only]);

  // Disponibilidad por día (se indexa una sola vez y se reutiliza para los 14 días).
  const appointmentIndex = useMemo(() => indexAppointments(appointments), [appointments]);
  const slotsByDay = useMemo(() => {
    const map = new Map();
    if (!selectedService) return map;
    for (const day of days) {
      map.set(day.iso, getAvailableSlots({
        dateStr: day.iso, durationMinutes: selectedService.duration_minutes, stations, schedules,
        blocks: scheduleBlocks, appointmentIndex, selectedStationId, timeZone,
      }));
    }
    return map;
  }, [days, selectedService, stations, schedules, scheduleBlocks, appointmentIndex, selectedStationId, timeZone]);

  const countsByDay = useMemo(() => {
    if (!selectedService) return null;
    return new Map([...slotsByDay].map(([iso, slots]) => [iso, slots.length]));
  }, [slotsByDay, selectedService]);

  const firstAvailableIso = useMemo(() => days.find((d) => (slotsByDay.get(d.iso)?.length ?? 0) > 0)?.iso ?? null, [days, slotsByDay]);
  const selectedDate = pickedDate ?? firstAvailableIso ?? days[0]?.iso ?? null;
  const availableSlots = slotsByDay.get(selectedDate) ?? [];
  const activeSlot = availableSlots.includes(selectedSlot) ? selectedSlot : null;

  const nextAvailable = useMemo(() => {
    const next = days.find((d) => d.iso > selectedDate && (slotsByDay.get(d.iso)?.length ?? 0) > 0);
    return next ? { iso: next.iso, label: next.isTomorrow ? "mañana" : formatLongDate(next.iso).toLowerCase() } : null;
  }, [days, slotsByDay, selectedDate]);

  const askEmail = tenant?.ask_client_email !== false;
  const requireEmail = Boolean(tenant?.require_client_email) && askEmail;
  const askPhone = tenant?.ask_client_phone !== false;
  const requirePhone = Boolean(tenant?.require_client_phone) && askPhone;
  const phoneOk = !askPhone || isValidPhone(clientPhone, { required: requirePhone });
  const nameOk = clientName.trim().length >= 2;
  const emailOk = !askEmail || isValidEmail(clientEmail, { required: requireEmail });
  const customOk =
    Object.keys(validateCustomValues(clientFields, customValues, { showErrors: true })).length ===
    0;
  const needsDepositMethod =
    deposit.required && depositMethods.both && !effectiveDepositMethod;
  const depositConfigured = !deposit.required || depositMethods.any;
  const canConfirm = Boolean(
    tenant &&
      selectedService &&
      selectedDate &&
      activeSlot &&
      nameOk &&
      phoneOk &&
      emailOk &&
      customOk &&
      depositConfigured &&
      !needsDepositMethod
  );

  // Pasos con numeración dinámica
  const steps = { service: 1, station: showStationPicker ? 2 : null };
  steps.date = showStationPicker ? 3 : 2;
  steps.time = steps.date + 1;
  steps.client = steps.time + 1;
  steps.pay = deposit.required && depositMethods.both ? steps.client + 1 : null;

  const scrollTo = useCallback((id) => {
    setTimeout(() => document.getElementById(id)?.scrollIntoView({ behavior: "smooth", block: "start" }), 120);
  }, []);

  const missing = !selectedService
    ? { id: "step-service", label: "Elegí un servicio" }
    : !activeSlot
    ? { id: "step-time", label: "Elegí un horario" }
    : !nameOk || !phoneOk || !emailOk || !customOk
    ? { id: "step-client", label: "Completá tus datos" }
    : deposit.required && !depositMethods.any
    ? { id: "step-pay", label: "Medio de pago no disponible" }
    : needsDepositMethod
    ? { id: "step-pay", label: "Elegí cómo pagar la seña" }
    : null;

  function resetFeedback() { setSubmitError(null); setPendingPaymentId(null); }

  async function startPayment(appointmentId) {
    const { data, error: fnErr } = await supabase.functions.invoke("create-deposit-preference", { body: { appointmentId } });
    if (fnErr || !data?.initPoint) {
      setPendingPaymentId(appointmentId);
      setSubmitError("Tu horario quedó reservado por 15 minutos, pero no pudimos abrir Mercado Pago. Probá de nuevo.");
      return false;
    }
    window.location.assign(data.initPoint);
    return true;
  }

  async function handleSubmit(e) {
    e.preventDefault();
    if (submitting) return;
    if (!canConfirm) {
      setShowErrors(true);
      if (missing) scrollTo(missing.id);
      return;
    }

    setSubmitting(true);
    setSubmitError(null);
    try {
      const methodForBooking = deposit.required
        ? effectiveDepositMethod || depositMethods.only
        : null;

      const booking = await createBooking({
        serviceId: selectedService.id,
        stationId: selectedStationId,
        date: selectedDate,
        startTime: activeSlot,
        clientName: clientName.trim(),
        clientPhone: askPhone ? clientPhone.trim() : "",
        clientEmail: askEmail ? clientEmail.trim() : "",
        customFields: serializeCustomValues(clientFields, customValues),
        depositMethod: methodForBooking,
      });

      if (remember) {
        saveClient({
          name: clientName.trim(),
          phone: clientPhone.trim(),
          email: clientEmail.trim(),
        });
      } else {
        forgetClient();
      }

      if (booking.status === "pending_payment") {
        if (booking.deposit_method === "alias" || methodForBooking === "alias") {
          navigate(`/confirmacion?appointmentId=${booking.id}`, { replace: true });
          return;
        }
        await startPayment(booking.id);
        return;
      }

      // Confirmación sin seña: disparar email (no bloquea la UI si falla)
      if (booking.client_email || clientEmail.trim()) {
        supabase.functions
          .invoke("send-appointment-email", {
            body: { appointmentId: booking.id, type: "confirmation" },
          })
          .catch(() => {});
      }

      setConfirmed(booking);
      window.scrollTo({ top: 0, behavior: "smooth" });
    } catch (err) {
      setSubmitError(err.message);
      if (err.code === "slot_taken" || err.code === "outside_schedule" || err.code === "slot_in_past") {
        setSelectedSlot(null);
        scrollTo("step-time");
      }
    } finally {
      setSubmitting(false);
    }
  }

  function startOver() {
    setConfirmed(null);
    setSelectedSlot(null);
    setPickedDate(null);
    setDepositMethod(depositMethods.only);
    resetFeedback();
    setShowErrors(false);
    refresh();
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  if (loading) return <div className="min-h-screen bg-bg"><BookingSkeleton /></div>;

  if (error || !tenant) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-bg px-4">
        <div className="max-w-sm space-y-3 rounded-2xl border border-line bg-surface p-6 text-center">
          <AlertTriangle className="mx-auto h-8 w-8 text-warn" aria-hidden />
          <p className="text-base font-semibold text-fg">Enlace no disponible</p>
          <p className="text-sm text-muted">{error ?? "No encontramos el comercio solicitado."}</p>
          <button onClick={refresh} className="rounded-xl border border-line px-4 py-2 text-sm font-semibold text-fg hover:bg-surface-2">Reintentar</button>
        </div>
      </div>
    );
  }

  const waBusiness = tenant.phone ? whatsappUrl(tenant.phone, `Hola ${tenant.business_name}, quiero reservar un turno.`) : null;

  const header = (
    <header className="space-y-3 border-b border-line pb-4">
      {fromDirectory && (
        <Link
          to="/negocios"
          className="inline-flex items-center gap-1.5 text-xs font-bold text-muted transition hover:text-fg"
        >
          <ArrowLeft className="h-3.5 w-3.5" aria-hidden />
          Volver a buscar
        </Link>
      )}
      <div className="flex items-center gap-3">
        {tenant.logo_url ? (
          <img
            src={tenant.logo_url}
            alt=""
            className="h-12 w-12 shrink-0 rounded-2xl object-cover"
          />
        ) : (
          <div
            aria-hidden
            className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-accent-soft text-base font-bold text-accent-text"
          >
            {initials(tenant.business_name)}
          </div>
        )}
        <div className="min-w-0">
          <h1 className="truncate text-lg font-bold text-fg">{tenant.business_name}</h1>
          <p className="text-xs text-muted">
            {tenant.address || "Reservá en menos de un minuto · Sin registro"}
          </p>
        </div>
      </div>
    </header>
  );

  if (legacyPayment && legacyAppt) {
    const q = new URLSearchParams({
      payment: legacyPayment,
      appointmentId: legacyAppt,
    });
    return <Navigate to={`/pago?${q}`} replace />;
  }

  if (confirmed) {
    return (
      <main className="min-h-screen bg-bg pb-10 text-fg">
        <div className="mx-auto max-w-md space-y-6 px-4 pt-6">
          {header}
          <BookingSuccess booking={confirmed} businessName={tenant.business_name} businessPhone={tenant.phone} timeZone={timeZone} onNewBooking={startOver} />
        </div>
      </main>
    );
  }

  return (
    <main className="safe-top min-h-screen bg-bg pb-[calc(11.5rem+env(safe-area-inset-bottom,0px))] text-fg">
      <div className="mx-auto max-w-md space-y-7 px-4 pt-6">
        {header}

        <form id="public-booking-form" onSubmit={handleSubmit} noValidate className="space-y-7">
          <StepSection id="step-service" number={steps.service} title="¿Qué servicio querés?" done={Boolean(selectedService)}>
            <ServiceSelector services={services} selectedServiceId={effectiveServiceId}
              getDeposit={(s) => resolveServiceDeposit(tenant, s)}
              onSelect={(id) => { setSelectedServiceId(id); setSelectedSlot(null); resetFeedback(); scrollTo(showStationPicker ? "step-station" : "step-date"); }} />
            {services.length === 0 && waBusiness && (
              <a
                href={waBusiness}
                target="_blank"
                rel="noopener noreferrer"
                className="mt-3 inline-flex w-full items-center justify-center rounded-xl bg-accent px-4 py-2.5 text-sm font-bold text-accent-fg"
              >
                Escribir por WhatsApp
              </a>
            )}
          </StepSection>

          {showStationPicker && (
            <StepSection id="step-station" number={steps.station} title="¿Con quién?" hint="Opcional" done={selectedStationId !== null}>
              <StationSelector stations={stations} selectedStationId={selectedStationId}
                onSelect={(id) => { setSelectedStationId(id); setSelectedSlot(null); resetFeedback(); }} />
            </StepSection>
          )}

          <StepSection id="step-date" number={steps.date} title="¿Qué día?" done={Boolean(selectedService && selectedDate && availableSlots.length > 0)}>
            <DateStripPicker days={days} selectedDate={selectedDate} countsByDay={countsByDay}
              onSelect={(iso) => { setPickedDate(iso); setSelectedSlot(null); resetFeedback(); scrollTo("step-time"); }} />
          </StepSection>

          <StepSection id="step-time" number={steps.time} title="¿A qué hora?"
            hint={selectedDate ? formatLongDate(selectedDate) : undefined} done={Boolean(activeSlot)}>
            <TimeSlotGrid slots={availableSlots} selectedSlot={activeSlot}
              disabledReason={!selectedService ? "Primero elegí un servicio para ver los horarios." : null}
              nextAvailable={nextAvailable}
              onJumpToNext={() => { setPickedDate(nextAvailable.iso); setSelectedSlot(null); }}
              onSelect={(slot) => { setSelectedSlot(slot); resetFeedback(); scrollTo("step-client"); }} />
          </StepSection>

          <StepSection
            id="step-client"
            number={steps.client}
            title="Tus datos"
            hint="Para enviarte el recordatorio"
            done={nameOk && phoneOk && emailOk && customOk}
          >
            <ClientForm
              name={clientName}
              phone={clientPhone}
              email={clientEmail}
              remember={remember}
              showErrors={showErrors}
              askEmail={askEmail}
              requireEmail={requireEmail}
              askPhone={askPhone}
              requirePhone={requirePhone}
              customFields={clientFields}
              customValues={customValues}
              onCustomChange={setCustomValues}
              onChange={(patch) => {
                if ("name" in patch) setClientName(patch.name);
                if ("phone" in patch) setClientPhone(patch.phone);
                if ("email" in patch) setClientEmail(patch.email);
              }}
              onRememberChange={setRemember}
            />
          </StepSection>

          {deposit.required && depositMethods.both && (
            <StepSection
              id="step-pay"
              number={steps.pay}
              title="Pago de la seña"
              done={Boolean(effectiveDepositMethod)}
            >
              <DepositMethodPicker
                methods={depositMethods}
                value={depositMethod}
                onChange={(m) => {
                  setDepositMethod(m);
                  resetFeedback();
                }}
                amount={deposit.amount}
                showErrors={showErrors}
              />
            </StepSection>
          )}

          {deposit.required && !depositMethods.any && (
            <div
              id="step-pay"
              role="alert"
              className="rounded-2xl border border-warn/40 bg-warn-soft p-3.5 text-sm text-fg"
            >
              Este servicio pide seña, pero el local todavía no configuró Mercado Pago ni
              transferencia por alias.
              {waBusiness && (
                <a
                  href={waBusiness}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="mt-3 inline-flex w-full items-center justify-center rounded-xl bg-accent px-4 py-2.5 text-sm font-bold text-accent-fg"
                >
                  Escribir por WhatsApp
                </a>
              )}
            </div>
          )}
        </form>

        {submitError && (
          <div role="alert" className="space-y-2 rounded-2xl border border-bad/40 bg-bad-soft p-3.5 text-sm text-fg">
            <p>{submitError}</p>
            {pendingPaymentId && (
              <button type="button" onClick={() => startPayment(pendingPaymentId)}
                className="rounded-xl bg-accent px-3.5 py-2 text-xs font-bold text-accent-fg">Reintentar pago</button>
            )}
          </div>
        )}
      </div>

      <BookingSummaryBar
        service={selectedService}
        date={selectedDate}
        slot={activeSlot}
        deposit={deposit}
        depositMethod={effectiveDepositMethod}
        depositMethods={depositMethods}
        canConfirm={canConfirm}
        submitting={submitting}
        missingLabel={missing?.label}
        onMissingClick={() => {
          setShowErrors(true);
          if (missing) scrollTo(missing.id);
        }}
      />
      <div className="mx-auto max-w-md px-4 pb-28 pt-4">
        <PoweredByNiva variant="bar" className="px-0 text-center" />
      </div>
    </main>
  );
}
