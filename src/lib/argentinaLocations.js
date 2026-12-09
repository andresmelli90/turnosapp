/** Provincias / jurisdicciones de Argentina para filtros de directorio. */
export const AR_PROVINCES = [
  "Buenos Aires",
  "CABA",
  "Catamarca",
  "Chaco",
  "Chubut",
  "Córdoba",
  "Corrientes",
  "Entre Ríos",
  "Formosa",
  "Jujuy",
  "La Pampa",
  "La Rioja",
  "Mendoza",
  "Misiones",
  "Neuquén",
  "Río Negro",
  "Salta",
  "San Juan",
  "San Luis",
  "Santa Cruz",
  "Santa Fe",
  "Santiago del Estero",
  "Tierra del Fuego",
  "Tucumán",
];

export function formatBusinessLocation({ address, city, province } = {}) {
  return [address, city, province].map((p) => String(p || "").trim()).filter(Boolean).join(", ");
}

/**
 * URL de Google Maps para un local (coords si hay; si no, búsqueda por dirección).
 * @returns {string|null}
 */
export function googleMapsUrl({ lat, lng, address, city, province, name } = {}) {
  const latN = Number(lat);
  const lngN = Number(lng);
  if (Number.isFinite(latN) && Number.isFinite(lngN)) {
    const q = encodeURIComponent(`${latN},${lngN}`);
    return `https://www.google.com/maps/search/?api=1&query=${q}`;
  }
  const place = formatBusinessLocation({ address, city, province });
  if (!place) return null;
  const label = String(name || "").trim();
  const q = encodeURIComponent(label ? `${label}, ${place}` : place);
  return `https://www.google.com/maps/search/?api=1&query=${q}`;
}
