const inputCls = (invalid) =>
  `w-full rounded-xl border bg-surface px-3.5 py-3 text-fg placeholder:text-muted/70 focus:outline-none focus:ring-2 focus:ring-accent/60 ${
    invalid ? "border-bad" : "border-line focus:border-accent"
  }`;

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

export function emptyCustomValues(fields = []) {
  const out = {};
  for (const f of fields) {
    out[f.field_key] = f.field_type === "boolean" ? false : "";
  }
  return out;
}

export function validateCustomValues(fields = [], values = {}, { showErrors = true } = {}) {
  if (!showErrors) return {};
  const errors = {};
  for (const f of fields) {
    const raw = values[f.field_key];
    if (f.field_type === "boolean") {
      if (f.required && raw !== true && raw !== false) {
        errors[f.field_key] = "Completá este campo.";
      }
      continue;
    }
    const text = String(raw ?? "").trim();
    if (!text) {
      if (f.required) errors[f.field_key] = "Completá este campo.";
      continue;
    }
    if (f.field_type === "select") {
      const opts = Array.isArray(f.options) ? f.options : [];
      if (!opts.includes(text)) errors[f.field_key] = "Elegí una opción válida.";
    }
  }
  return errors;
}

export function serializeCustomValues(fields = [], values = {}) {
  const out = {};
  for (const f of fields) {
    if (f.field_type === "boolean") {
      out[f.field_key] = Boolean(values[f.field_key]);
      continue;
    }
    const text = String(values[f.field_key] ?? "").trim();
    if (text) out[f.field_key] = text;
  }
  return out;
}

export function CustomFieldsInputs({
  fields = [],
  values = {},
  onChange,
  showErrors = false,
  compact = false,
}) {
  if (!fields.length) return null;
  const errors = validateCustomValues(fields, values, { showErrors });

  return (
    <div className={compact ? "space-y-3" : "space-y-3"}>
      {fields.map((f) => {
        const id = `custom-${f.field_key}`;
        const err = errors[f.field_key] || null;
        const label = (
          <>
            {f.label}
            {!f.required && (
              <span className="font-normal text-muted"> (opcional)</span>
            )}
          </>
        );

        if (f.field_type === "boolean") {
          return (
            <label
              key={f.id || f.field_key}
              className="flex cursor-pointer items-start gap-2.5 rounded-xl border border-line bg-surface px-3.5 py-3"
            >
              <input
                id={id}
                type="checkbox"
                checked={Boolean(values[f.field_key])}
                onChange={(e) =>
                  onChange({ ...values, [f.field_key]: e.target.checked })
                }
                className="mt-0.5 h-4 w-4 rounded accent-accent"
              />
              <span className="min-w-0 text-sm text-fg">{label}</span>
            </label>
          );
        }

        if (f.field_type === "select") {
          const opts = Array.isArray(f.options) ? f.options : [];
          return (
            <Field key={f.id || f.field_key} id={id} label={label} error={err}>
              <select
                id={id}
                value={values[f.field_key] ?? ""}
                onChange={(e) =>
                  onChange({ ...values, [f.field_key]: e.target.value })
                }
                aria-invalid={Boolean(err)}
                className={inputCls(err)}
              >
                <option value="">Elegí una opción</option>
                {opts.map((opt) => (
                  <option key={opt} value={opt}>
                    {opt}
                  </option>
                ))}
              </select>
            </Field>
          );
        }

        return (
          <Field key={f.id || f.field_key} id={id} label={label} error={err}>
            <input
              id={id}
              type="text"
              value={values[f.field_key] ?? ""}
              maxLength={500}
              onChange={(e) =>
                onChange({ ...values, [f.field_key]: e.target.value })
              }
              aria-invalid={Boolean(err)}
              className={inputCls(err)}
            />
          </Field>
        );
      })}
    </div>
  );
}

export function formatCustomFieldValue(field, value) {
  if (field?.field_type === "boolean") {
    if (value === true) return "Sí";
    if (value === false) return "No";
    return "—";
  }
  const text = String(value ?? "").trim();
  return text || "—";
}
