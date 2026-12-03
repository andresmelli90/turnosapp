/** Normaliza un código de reserva para lookup / display. */
export function normalizeBookingCode(raw) {
  return String(raw ?? "")
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, "");
}

/** Formato visual: ABC123 → ABC-123 */
export function formatBookingCode(raw) {
  const code = normalizeBookingCode(raw);
  if (code.length === 6) return `${code.slice(0, 3)}-${code.slice(3)}`;
  return code;
}

export function manageBookingUrl(code, origin = window.location.origin) {
  const normalized = normalizeBookingCode(code);
  if (!normalized) return `${origin}/gestionar`;
  return `${origin}/gestionar/${normalized}`;
}

export function cancelBookingUrl(token, origin = window.location.origin) {
  if (!token) return null;
  return `${origin}/cancel/${token}`;
}
