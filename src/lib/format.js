export function formatMoney(amount) {
  return Number(amount ?? 0).toLocaleString("es-AR", {
    style: "currency",
    currency: "ARS",
    maximumFractionDigits: 0,
  });
}

/** Normaliza un teléfono argentino a formato internacional para wa.me (549 + área + número). */
export function normalizeArPhone(raw) {
  let digits = String(raw ?? "").replace(/\D/g, "");
  if (!digits) return "";
  if (digits.startsWith("00")) digits = digits.slice(2);
  if (digits.startsWith("54")) {
    digits = digits.slice(2);
    if (digits.startsWith("9")) digits = digits.slice(1);
  }
  if (digits.startsWith("0")) digits = digits.slice(1);
  // 15 después del código de área (ej. 261 15 5551234) → se quita
  digits = digits.replace(/^(\d{2,4})15(\d{6,8})$/, "$1$2");
  return `549${digits}`;
}

/** WhatsApp/teléfono: vacío = ok si no es required; si hay valor, 8–15 dígitos. */
export function isValidPhone(raw, { required = false } = {}) {
  const digits = String(raw ?? "").replace(/\D/g, "");
  if (!digits) return !required;
  return digits.length >= 8 && digits.length <= 15;
}

/** Email opcional: vacío = ok; si hay valor, debe ser formato básico válido. */
export function isValidEmail(raw, { required = false } = {}) {
  const value = String(raw ?? "").trim();
  if (!value) return !required;
  return /^[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}$/.test(value);
}

export function whatsappUrl(phone, text) {
  const normalized = normalizeArPhone(phone);
  if (!normalized) return null;
  return `https://wa.me/${normalized}?text=${encodeURIComponent(text)}`;
}

export function initials(name) {
  return (
    String(name ?? "")
      .trim()
      .split(/\s+/)
      .slice(0, 2)
      .map((w) => w[0]?.toUpperCase() ?? "")
      .join("") || "?"
  );
}
