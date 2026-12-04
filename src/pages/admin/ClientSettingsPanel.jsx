import { useMemo, useState } from "react";
import { Check, Plus, Save, Trash2 } from "lucide-react";
import { supabase } from "../../lib/supabase";

const INPUT_CLASS =
  "w-full rounded-xl border border-line bg-bg px-3.5 py-2.5 text-sm text-fg placeholder:text-muted/70 focus:border-accent focus:outline-none focus:ring-2 focus:ring-accent/15";

const PRIMARY_BTN =
  "inline-flex items-center justify-center gap-2 rounded-xl bg-accent px-4 py-2.5 text-sm font-bold text-accent-fg disabled:opacity-50";

function Switch({ checked, onChange, id }) {
  return (
    <button
      type="button"
      id={id}
      role="switch"
      aria-checked={checked}
      onClick={() => onChange(!checked)}
      className={`relative inline-flex h-7 w-12 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors ${
        checked ? "bg-accent" : "bg-surface-2"
      }`}
    >
      <span
        className={`pointer-events-none inline-block h-6 w-6 transform rounded-full bg-surface shadow-sm transition ${
          checked ? "translate-x-5" : "translate-x-0"
        }`}
      />
    </button>
  );
}

function slugifyKey(label) {
  return String(label || "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "")
    .replace(/^([^a-z])/, "f_$1")
    .slice(0, 40);
}

const TYPE_LABEL = {
  text: "Texto",
  select: "Lista",
  boolean: "Sí / No",
};

export function ClientSettingsPanel({
  tenant,
  fields,
  setFields,
  askClientEmail,
  setAskClientEmail,
  requireClientEmail,
  setRequireClientEmail,
  askClientPhone,
  setAskClientPhone,
  requireClientPhone,
  setRequireClientPhone,
  onSaveContactFlags,
  savingContact,
  contactSaved,
  setErrorMsg,
}) {
  const [newLabel, setNewLabel] = useState("");
  const [newType, setNewType] = useState("text");
  const [newRequired, setNewRequired] = useState(false);
  const [newOptions, setNewOptions] = useState("");
  const [adding, setAdding] = useState(false);
  const [savingId, setSavingId] = useState(null);
  const [deletingId, setDeletingId] = useState(null);

  const sorted = useMemo(
    () => [...fields].sort((a, b) => a.sort_order - b.sort_order || a.created_at?.localeCompare(b.created_at || "")),
    [fields]
  );

  async function handleAdd(e) {
    e.preventDefault();
    if (!tenant?.id || !newLabel.trim()) return;

    const options =
      newType === "select"
        ? newOptions
            .split("\n")
            .map((x) => x.trim())
            .filter(Boolean)
            .slice(0, 30)
        : [];

    if (newType === "select" && options.length < 2) {
      setErrorMsg("La lista necesita al menos 2 opciones (una por línea).");
      return;
    }

    let fieldKey = slugifyKey(newLabel);
    if (fieldKey.length < 2) fieldKey = `campo_${Date.now().toString(36)}`;
    if (fields.some((f) => f.field_key === fieldKey)) {
      fieldKey = `${fieldKey}_${Math.random().toString(36).slice(2, 5)}`;
    }

    setAdding(true);
    setErrorMsg(null);
    const sortOrder = fields.reduce((m, f) => Math.max(m, f.sort_order || 0), 0) + 1;
    const { data, error } = await supabase
      .from("client_form_fields")
      .insert({
        tenant_id: tenant.id,
        field_key: fieldKey,
        label: newLabel.trim().slice(0, 80),
        field_type: newType,
        required: newRequired,
        options,
        sort_order: sortOrder,
        is_active: true,
      })
      .select()
      .single();
    setAdding(false);

    if (error) {
      setErrorMsg("No se pudo crear el campo. Probá con otro nombre.");
      return;
    }

    setFields((prev) => [...prev, data]);
    setNewLabel("");
    setNewType("text");
    setNewRequired(false);
    setNewOptions("");
  }

  async function patchField(id, patch) {
    setSavingId(id);
    setErrorMsg(null);
    const { data, error } = await supabase
      .from("client_form_fields")
      .update(patch)
      .eq("id", id)
      .select()
      .single();
    setSavingId(null);
    if (error) {
      setErrorMsg("No se pudo actualizar el campo.");
      return;
    }
    setFields((prev) => prev.map((f) => (f.id === id ? data : f)));
  }

  async function handleDelete(id) {
    setDeletingId(id);
    setErrorMsg(null);
    const { error } = await supabase.from("client_form_fields").delete().eq("id", id);
    setDeletingId(null);
    if (error) {
      setErrorMsg("No se pudo eliminar el campo.");
      return;
    }
    setFields((prev) => prev.filter((f) => f.id !== id));
  }

  return (
    <div className="space-y-5">
      <section className="space-y-3 rounded-2xl border border-line bg-surface p-5">
        <div>
          <h2 className="text-sm font-semibold text-fg">Campos de contacto</h2>
          <p className="mt-1 text-xs text-muted">
            Nombre y apellido siempre se piden. Configurá WhatsApp y email.
          </p>
        </div>

        <div className="space-y-2 rounded-xl border border-line bg-bg p-3">
          <div className="flex items-center justify-between gap-4">
            <div className="min-w-0">
              <p className="text-sm font-medium text-fg">Pedir WhatsApp</p>
              <p className="text-xs text-muted">Mostrar el campo en la reserva.</p>
            </div>
            <Switch
              id="client-ask-phone"
              checked={askClientPhone}
              onChange={(v) => {
                setAskClientPhone(v);
                if (!v) setRequireClientPhone(false);
              }}
            />
          </div>
          {askClientPhone && (
            <div className="flex items-center justify-between gap-4 border-t border-line/70 pt-2.5">
              <div className="min-w-0">
                <p className="text-sm font-medium text-fg">WhatsApp obligatorio</p>
              </div>
              <Switch
                id="client-require-phone"
                checked={requireClientPhone}
                onChange={setRequireClientPhone}
              />
            </div>
          )}
        </div>

        <div className="space-y-2 rounded-xl border border-line bg-bg p-3">
          <div className="flex items-center justify-between gap-4">
            <div className="min-w-0">
              <p className="text-sm font-medium text-fg">Pedir email</p>
              <p className="text-xs text-muted">Confirmación y recordatorios.</p>
            </div>
            <Switch
              id="client-ask-email"
              checked={askClientEmail}
              onChange={(v) => {
                setAskClientEmail(v);
                if (!v) setRequireClientEmail(false);
              }}
            />
          </div>
          {askClientEmail && (
            <div className="flex items-center justify-between gap-4 border-t border-line/70 pt-2.5">
              <div className="min-w-0">
                <p className="text-sm font-medium text-fg">Email obligatorio</p>
              </div>
              <Switch
                id="client-require-email"
                checked={requireClientEmail}
                onChange={setRequireClientEmail}
              />
            </div>
          )}
        </div>

        <div className="flex items-center justify-end gap-3">
          {contactSaved && (
            <span className="inline-flex items-center gap-1 text-xs text-ok">
              <Check className="h-3.5 w-3.5" />
              Guardado
            </span>
          )}
          <button
            type="button"
            disabled={savingContact}
            onClick={onSaveContactFlags}
            className={`${PRIMARY_BTN} text-xs py-2`}
          >
            <Save className="h-3.5 w-3.5" />
            {savingContact ? "Guardando…" : "Guardar contacto"}
          </button>
        </div>
      </section>

      <section className="space-y-4 rounded-2xl border border-line bg-surface p-5">
        <div>
          <h2 className="text-sm font-semibold text-fg">Campos personalizados</h2>
          <p className="mt-1 text-xs text-muted">
            Texto, lista de opciones o sí/no. Se piden en la reserva pública y en turnos manuales.
          </p>
        </div>

        <div className="space-y-2">
          {sorted.length === 0 && (
            <p className="rounded-xl border border-dashed border-line bg-bg px-4 py-6 text-center text-xs text-muted">
              Todavía no hay campos personalizados.
            </p>
          )}
          {sorted.map((field) => (
            <div
              key={field.id}
              className="rounded-xl border border-line bg-bg p-3.5 space-y-2"
            >
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div className="min-w-0">
                  <p className="text-sm font-semibold text-fg">{field.label}</p>
                  <p className="text-[11px] text-muted">
                    {TYPE_LABEL[field.field_type] || field.field_type}
                    {field.required ? " · Obligatorio" : " · Opcional"}
                    {!field.is_active ? " · Oculto" : ""}
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  <Switch
                    id={`active-${field.id}`}
                    checked={field.is_active}
                    onChange={(v) => patchField(field.id, { is_active: v })}
                  />
                  <button
                    type="button"
                    disabled={deletingId === field.id || savingId === field.id}
                    onClick={() => handleDelete(field.id)}
                    className="inline-flex h-9 w-9 items-center justify-center rounded-lg border border-line text-muted hover:border-bad/40 hover:text-bad disabled:opacity-50"
                    aria-label={`Eliminar ${field.label}`}
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>
              <div className="flex flex-wrap items-center gap-3">
                <label className="inline-flex items-center gap-2 text-xs text-muted">
                  <input
                    type="checkbox"
                    checked={field.required}
                    disabled={savingId === field.id}
                    onChange={(e) => patchField(field.id, { required: e.target.checked })}
                    className="h-3.5 w-3.5 rounded accent-accent"
                  />
                  Obligatorio
                </label>
                {field.field_type === "select" && Array.isArray(field.options) && (
                  <p className="text-[11px] text-muted">
                    Opciones: {field.options.join(" · ")}
                  </p>
                )}
              </div>
            </div>
          ))}
        </div>

        <form onSubmit={handleAdd} className="space-y-3 rounded-xl border border-dashed border-line bg-bg p-3.5">
          <p className="text-xs font-semibold text-fg">Agregar campo</p>
          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs text-muted" htmlFor="new-field-label">
                Etiqueta
              </label>
              <input
                id="new-field-label"
                value={newLabel}
                onChange={(e) => setNewLabel(e.target.value)}
                className={INPUT_CLASS}
                placeholder="Ej. Obra social"
                maxLength={80}
                required
              />
            </div>
            <div>
              <label className="mb-1 block text-xs text-muted" htmlFor="new-field-type">
                Tipo
              </label>
              <select
                id="new-field-type"
                value={newType}
                onChange={(e) => setNewType(e.target.value)}
                className={INPUT_CLASS}
              >
                <option value="text">Texto</option>
                <option value="select">Lista de opciones</option>
                <option value="boolean">Sí / No</option>
              </select>
            </div>
          </div>
          {newType === "select" && (
            <div>
              <label className="mb-1 block text-xs text-muted" htmlFor="new-field-options">
                Opciones (una por línea)
              </label>
              <textarea
                id="new-field-options"
                rows={3}
                value={newOptions}
                onChange={(e) => setNewOptions(e.target.value)}
                className={INPUT_CLASS}
                placeholder={"OSDE\nSwiss Medical\nParticular"}
              />
            </div>
          )}
          <label className="inline-flex items-center gap-2 text-xs text-muted">
            <input
              type="checkbox"
              checked={newRequired}
              onChange={(e) => setNewRequired(e.target.checked)}
              className="h-3.5 w-3.5 rounded accent-accent"
            />
            Obligatorio al reservar
          </label>
          <div className="flex justify-end">
            <button type="submit" disabled={adding || !newLabel.trim()} className={`${PRIMARY_BTN} text-xs py-2`}>
              <Plus className="h-3.5 w-3.5" />
              {adding ? "Agregando…" : "Agregar campo"}
            </button>
          </div>
        </form>
      </section>
    </div>
  );
}
