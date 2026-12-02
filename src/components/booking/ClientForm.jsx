import { useState } from "react";
import { isValidEmail, isValidPhone } from "../../lib/format";

function Field({ id, label, hint, error, children }) {
  return (
    <div className="space-y-1">
      <label htmlFor={id} className="block text-xs font-medium text-fg">
        {label}
      </label>
      {children}
      {error && (
        <p id={`${id}-error`} role="alert" className="text-xs text-bad">
          {error}
        </p>
      )}
      {!error && hint && (
        <p id={`${id}-hint`} className="text-[11px] text-muted">
          {hint}
        </p>
      )}
    </div>
  );
}

const inputCls = (invalid) =>
  `w-full rounded-xl border bg-surface px-3.5 py-3 text-fg placeholder:text-muted/70 focus:outline-none focus:ring-2 focus:ring-accent/60 ${
    invalid ? "border-bad" : "border-line focus:border-accent"
  }`;

export function ClientForm({
  name,
  phone,
  email = "",
  remember,
  onChange,
  onRememberChange,
  showErrors,
  askEmail = true,
}) {
  const [touched, setTouched] = useState({});
  const nameError =
    (touched.name || showErrors) && name.trim().length < 2
      ? "Ingresá tu nombre y apellido."
      : null;
  const phoneError =
    (touched.phone || showErrors) && !isValidPhone(phone)
      ? "Ingresá un WhatsApp válido, con código de área (ej. 261 555 1234)."
      : null;
  const emailError =
    askEmail &&
    (touched.email || showErrors) &&
    !isValidEmail(email)
      ? "Ingresá un email válido (o dejalo vacío)."
      : null;

  return (
    <div className="space-y-3">
      <Field id="client-name" label="Nombre y apellido" error={nameError}>
        <input
          id="client-name"
          type="text"
          autoComplete="name"
          value={name}
          maxLength={80}
          placeholder="Ej. Carlos Gómez"
          aria-invalid={Boolean(nameError)}
          aria-describedby={nameError ? "client-name-error" : undefined}
          onChange={(e) => onChange({ name: e.target.value })}
          onBlur={() => setTouched((t) => ({ ...t, name: true }))}
          className={inputCls(nameError)}
        />
      </Field>
      <Field
        id="client-phone"
        label="WhatsApp"
        error={phoneError}
        hint="Solo lo usamos para recordarte el turno."
      >
        <input
          id="client-phone"
          type="tel"
          inputMode="tel"
          autoComplete="tel"
          value={phone}
          maxLength={20}
          placeholder="Ej. 261 555 1234"
          aria-invalid={Boolean(phoneError)}
          aria-describedby={
            phoneError ? "client-phone-error" : "client-phone-hint"
          }
          onChange={(e) => onChange({ phone: e.target.value })}
          onBlur={() => setTouched((t) => ({ ...t, phone: true }))}
          className={inputCls(phoneError)}
        />
      </Field>
      {askEmail && (
        <Field
          id="client-email"
          label={
            <>
              Email <span className="font-normal text-muted">(opcional)</span>
            </>
          }
          error={emailError}
          hint="Te enviamos la confirmación y un recordatorio el día anterior."
        >
          <input
            id="client-email"
            type="email"
            autoComplete="email"
            inputMode="email"
            value={email}
            maxLength={120}
            placeholder="Ej. carlos@email.com"
            aria-invalid={Boolean(emailError)}
            aria-describedby={
              emailError ? "client-email-error" : "client-email-hint"
            }
            onChange={(e) => onChange({ email: e.target.value })}
            onBlur={() => setTouched((t) => ({ ...t, email: true }))}
            className={inputCls(emailError)}
          />
        </Field>
      )}
      <label className="flex cursor-pointer items-center gap-2 text-xs text-muted">
        <input
          type="checkbox"
          checked={remember}
          onChange={(e) => onRememberChange(e.target.checked)}
          className="h-4 w-4 rounded accent-accent"
        />
        Recordar mis datos en este dispositivo
      </label>
    </div>
  );
}
