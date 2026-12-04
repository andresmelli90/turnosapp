import { useEffect, useState } from "react";
import {
  CalendarDays,
  Check,
  Clock3,
  Phone,
  Scissors,
  UserRound,
  X,
} from "lucide-react";
import { formatDisplayDate, addMinutesToTime } from "../../lib/dates";
import { isValidEmail, isValidPhone } from "../../lib/format";
import {
  CustomFieldsInputs,
  emptyCustomValues,
  serializeCustomValues,
  validateCustomValues,
} from "../booking/CustomFieldsInputs";

const field =
  "w-full min-w-0 rounded-xl border border-line bg-bg px-3 py-2.5 text-sm text-fg transition placeholder:text-muted/70 focus:border-accent focus:outline-none focus:ring-2 focus:ring-accent/15 disabled:cursor-not-allowed disabled:opacity-60";
const label = "mb-1.5 block text-xs font-semibold text-fg";

export function ManualBookingModal({
  open,
  date,
  stations,
  services,
  clientFields = [],
  defaultStationId,
  defaultTime = "10:00",
  onClose,
  onSave,
}) {
  const [stationId, setStationId] = useState("");
  const [serviceId, setServiceId] = useState("");
  const [bookingDate, setBookingDate] = useState(date);
  const [time, setTime] = useState(defaultTime);
  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [email, setEmail] = useState("");
  const [customValues, setCustomValues] = useState({});
  const [showCustomErrors, setShowCustomErrors] = useState(false);
  const [error, setError] = useState(null);
  const [saving, setSaving] = useState(false);

  const activeFields = clientFields.filter((f) => f.is_active !== false);

  useEffect(() => {
    if (!open) return;
    setStationId(defaultStationId || stations[0]?.id || "");
    setServiceId(services[0]?.id || "");
    setBookingDate(date);
    setTime(defaultTime || "10:00");
    setName("");
    setPhone("");
    setEmail("");
    setCustomValues(emptyCustomValues(activeFields));
    setShowCustomErrors(false);
    setError(null);
  }, [open, defaultStationId, stations, services, date, defaultTime, clientFields]);

  useEffect(() => {
    if (!open) return;
    const onKey = (event) => {
      if (event.key === "Escape" && !saving) onClose();
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [open, onClose, saving]);

  if (!open) return null;

  const selectedService = services.find((service) => service.id === serviceId);
  const endTime = selectedService && time
    ? addMinutesToTime(time, selectedService.duration_minutes)
    : null;

  async function submit(event) {
    event.preventDefault();
    const service = services.find((item) => item.id === serviceId);

    if (!stations.some((station) => station.id === stationId) || !service || name.trim().length < 2 || !bookingDate || !time) {
      setError("Completá puesto, servicio, fecha, horario y un nombre válido para el cliente.");
      return;
    }

    if (phone.trim() && !isValidPhone(phone)) {
      setError("El WhatsApp no parece válido. Dejalo vacío o corregilo.");
      return;
    }

    if (email.trim() && !isValidEmail(email)) {
      setError("El email no parece válido. Dejalo vacío o corregilo.");
      return;
    }

    const customErrors = validateCustomValues(activeFields, customValues, {
      showErrors: true,
    });
    if (Object.keys(customErrors).length > 0) {
      setShowCustomErrors(true);
      setError("Completá los campos adicionales del cliente.");
      return;
    }

    setSaving(true);
    setError(null);
    try {
      await onSave({
        station_id: stationId,
        service_id: service.id,
        client_name: name.trim(),
        client_phone: phone.trim(),
        client_email: email.trim() || null,
        custom_fields: serializeCustomValues(activeFields, customValues),
        date: bookingDate,
        start_time: `${time}:00`,
        end_time: addMinutesToTime(time, service.duration_minutes),
      });
    } catch (err) {
      setError(err?.message || "No se pudo guardar el turno. Intentá nuevamente.");
    } finally {
      setSaving(false);
    }
  }

  const close = () => {
    if (!saving) onClose();
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-black/60 p-0 backdrop-blur-sm sm:items-center sm:p-4"
      onMouseDown={(event) => event.target === event.currentTarget && close()}
    >
      <section
        role="dialog"
        aria-modal="true"
        aria-labelledby="manual-title"
        aria-describedby="manual-description"
        className="pop-in flex max-h-[92dvh] w-full max-w-lg flex-col overflow-hidden rounded-t-3xl border border-line bg-surface shadow-2xl sm:rounded-3xl"
      >
        <header className="flex items-start justify-between gap-4 border-b border-line px-5 py-4 sm:px-6">
          <div className="flex min-w-0 items-start gap-3">
            <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl bg-accent-soft text-accent-text">
              <CalendarDays className="h-5 w-5" aria-hidden="true" />
            </span>
            <div className="min-w-0">
              <h2 id="manual-title" className="text-base font-bold tracking-tight text-fg">
                Agendar turno manual
              </h2>
              <p id="manual-description" className="mt-0.5 text-xs text-muted">
                Cargá fecha, horario y datos del cliente.
              </p>
              {bookingDate && (
                <p className="mt-2 inline-flex items-center gap-1.5 rounded-lg bg-bg px-2 py-1 text-xs font-medium text-fg">
                  <CalendarDays className="h-3.5 w-3.5 text-muted" aria-hidden="true" />
                  {formatDisplayDate(bookingDate)}
                  {time ? ` · ${time} hs` : ""}
                </p>
              )}
            </div>
          </div>
          <button
            type="button"
            onClick={close}
            disabled={saving}
            aria-label="Cerrar ventana"
            className="rounded-xl border border-line p-2 text-muted transition hover:bg-surface-2 hover:text-fg disabled:cursor-not-allowed disabled:opacity-40"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </header>

        <form onSubmit={submit} className="min-h-0 space-y-5 overflow-y-auto px-5 py-5 sm:px-6">
          <div className="space-y-1.5">
            <label htmlFor="m-station" className={label}>Puesto</label>
            <select
              id="m-station"
              required
              value={stationId}
              onChange={(event) => setStationId(event.target.value)}
              className={field}
              disabled={saving || stations.length === 0}
            >
              {stations.length === 0 && <option value="">No hay puestos disponibles</option>}
              {stations.map((station) => (
                <option key={station.id} value={station.id}>{station.name}</option>
              ))}
            </select>
          </div>

          <div>
            <label htmlFor="m-service" className={label}>Servicio</label>
            <div className="relative">
              <Scissors className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted" aria-hidden="true" />
              <select
                id="m-service"
                required
                value={serviceId}
                onChange={(event) => setServiceId(event.target.value)}
                className={`${field} pl-9`}
                disabled={saving || services.length === 0}
              >
                {services.length === 0 && <option value="">No hay servicios disponibles</option>}
                {services.map((service) => (
                  <option key={service.id} value={service.id}>
                    {service.name} · {service.duration_minutes} min
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div className="min-w-0">
              <label htmlFor="m-date" className={label}>Fecha</label>
              <div className="relative">
                <CalendarDays className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted" aria-hidden="true" />
                <input
                  id="m-date"
                  type="date"
                  required
                  value={bookingDate}
                  onChange={(event) => setBookingDate(event.target.value)}
                  className={`${field} pl-9`}
                  disabled={saving}
                />
              </div>
            </div>
            <div className="min-w-0">
              <label htmlFor="m-time" className={label}>Hora de inicio</label>
              <div className="relative">
                <Clock3 className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted" aria-hidden="true" />
                <input
                  id="m-time"
                  type="time"
                  step="900"
                  required
                  value={time}
                  onChange={(event) => setTime(event.target.value)}
                  className={`${field} pl-9`}
                  disabled={saving}
                />
              </div>
            </div>
          </div>

          {selectedService && endTime && (
            <div className="flex items-center justify-between gap-3 rounded-xl border border-accent/20 bg-accent-soft/50 px-3.5 py-3">
              <div className="min-w-0">
                <p className="text-xs font-semibold text-fg">Duración del turno</p>
                <p className="mt-0.5 truncate text-xs text-muted">{selectedService.name} · {selectedService.duration_minutes} minutos</p>
              </div>
              <div className="shrink-0 text-right">
                <p className="text-[10px] font-medium uppercase tracking-wide text-muted">Horario estimado</p>
                <p className="mt-0.5 text-sm font-bold tabular-nums text-accent-text">
                  {String(time).slice(0, 5)} – {String(endTime).slice(0, 5)}
                </p>
              </div>
            </div>
          )}

          <div>
            <label htmlFor="m-name" className={label}>Nombre del cliente</label>
            <div className="relative">
              <UserRound className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted" aria-hidden="true" />
              <input
                id="m-name"
                type="text"
                required
                minLength={2}
                autoFocus
                autoComplete="name"
                placeholder="Ej. Carlos Gómez"
                value={name}
                onChange={(event) => setName(event.target.value)}
                className={`${field} pl-9`}
                disabled={saving}
              />
            </div>
          </div>

          <div>
            <label htmlFor="m-phone" className={label}>
              WhatsApp <span className="font-normal text-muted">(opcional)</span>
            </label>
            <div className="relative">
              <Phone className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted" aria-hidden="true" />
              <input
                id="m-phone"
                type="tel"
                inputMode="tel"
                autoComplete="tel"
                placeholder="Ej. 261 555 1234"
                value={phone}
                onChange={(event) => setPhone(event.target.value)}
                className={`${field} pl-9`}
                disabled={saving}
              />
            </div>
            <p className="mt-1.5 text-[11px] text-muted">Podés dejarlo vacío si el cliente no tiene WhatsApp.</p>
          </div>

          <div>
            <label htmlFor="m-email" className={label}>
              Email <span className="font-normal text-muted">(opcional)</span>
            </label>
            <input
              id="m-email"
              type="email"
              autoComplete="email"
              placeholder="Ej. cliente@email.com"
              value={email}
              onChange={(event) => setEmail(event.target.value)}
              className={field}
              disabled={saving}
            />
            <p className="mt-1.5 text-[11px] text-muted">Si lo cargás, le enviamos confirmación y recordatorio.</p>
          </div>

          {activeFields.length > 0 && (
            <CustomFieldsInputs
              fields={activeFields}
              values={customValues}
              onChange={setCustomValues}
              showErrors={showCustomErrors}
              compact
            />
          )}

          {error && (
            <p role="alert" aria-live="polite" className="rounded-xl border border-bad/40 bg-bad-soft px-3.5 py-3 text-sm text-fg">
              {error}
            </p>
          )}

          <footer className="-mx-5 flex flex-col-reverse gap-2 border-t border-line bg-surface px-5 pb-[max(1.25rem,env(safe-area-inset-bottom))] pt-4 sm:-mx-6 sm:flex-row sm:justify-end sm:px-6">
            <button
              type="button"
              onClick={close}
              disabled={saving}
              className="rounded-xl border border-line px-4 py-2.5 text-sm font-semibold text-fg transition hover:bg-surface-2 disabled:cursor-not-allowed disabled:opacity-50"
            >
              Cancelar
            </button>
            <button
              type="submit"
              disabled={saving || stations.length === 0 || services.length === 0}
              className="inline-flex items-center justify-center gap-2 rounded-xl bg-accent px-5 py-2.5 text-sm font-bold text-accent-fg shadow-sm transition hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-50"
            >
              {saving ? (
                <>
                  <span className="h-4 w-4 animate-spin rounded-full border-2 border-current border-r-transparent" aria-hidden="true" />
                  Guardando…
                </>
              ) : (
                <>
                  <Check className="h-4 w-4" aria-hidden="true" />
                  Guardar turno
                </>
              )}
            </button>
          </footer>
        </form>
      </section>
    </div>
  );
}
