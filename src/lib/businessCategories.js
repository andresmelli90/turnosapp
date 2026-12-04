/** Categorías fijas del directorio (id estable + etiqueta visible). */
export const BUSINESS_CATEGORIES = [
  { id: "barberia", label: "Barbería" },
  { id: "peluqueria", label: "Peluquería" },
  { id: "estetica", label: "Estética" },
  { id: "unas", label: "Uñas" },
  { id: "spa", label: "Spa / bienestar" },
  { id: "masajes", label: "Masajes" },
  { id: "tatuajes", label: "Tatuajes / piercing" },
  { id: "consultorio", label: "Consultorio médico" },
  { id: "odontologia", label: "Odontología" },
  { id: "psicologia", label: "Psicología" },
  { id: "veterinaria", label: "Veterinaria" },
  { id: "gimnasio", label: "Gimnasio" },
  { id: "yoga", label: "Yoga / pilates" },
  { id: "otro", label: "Otro" },
];

const LABEL_BY_ID = Object.fromEntries(
  BUSINESS_CATEGORIES.map((c) => [c.id, c.label])
);

export function categoryLabel(id) {
  return LABEL_BY_ID[id] || id;
}

export function normalizeCategories(raw) {
  if (!Array.isArray(raw)) return [];
  const allowed = new Set(BUSINESS_CATEGORIES.map((c) => c.id));
  return [...new Set(raw.map((v) => String(v || "").trim()).filter((id) => allowed.has(id)))];
}
