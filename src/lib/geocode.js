import { AR_PROVINCES } from "./argentinaLocations";

const PHOTON_URL = "https://photon.komoot.io/api/";
/** Centro aprox. de Argentina para sesgar resultados. */
const AR_BIAS = { lat: -34.6, lon: -58.4 };

function normalizeText(value) {
  return String(value || "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .trim();
}

/** Mapea el state de Photon a la lista fija de provincias. */
export function mapPhotonStateToProvince(state) {
  const raw = String(state || "").trim();
  if (!raw) return "";
  const n = normalizeText(raw);

  if (
    n.includes("ciudad autonoma") ||
    n === "caba" ||
    n.includes("capital federal") ||
    n === "buenos aires c.f." ||
    n.includes("autonomous city")
  ) {
    return "CABA";
  }

  const exact = AR_PROVINCES.find((p) => normalizeText(p) === n);
  if (exact) return exact;

  const partial = AR_PROVINCES.find(
    (p) => n.includes(normalizeText(p)) || normalizeText(p).includes(n)
  );
  return partial || "";
}

function buildAddressLine(props) {
  const street = [props.street || props.name, props.housenumber].filter(Boolean).join(" ");
  if (street && props.street) return street;
  if (props.name && props.city && props.name !== props.city) return props.name;
  return street || props.name || "";
}

/**
 * Autocomplete vía Photon (OSM, gratis).
 * @returns {Promise<Array<{ id: string, label: string, address: string, city: string, province: string, lat: number, lng: number }>>}
 */
export async function searchAddressSuggestions(query, { signal, limit = 6 } = {}) {
  const q = String(query || "").trim();
  if (q.length < 3) return [];

  const url = new URL(PHOTON_URL);
  url.searchParams.set("q", q);
  // Photon solo acepta: default, de, en, fr (no "es").
  url.searchParams.set("lang", "en");
  url.searchParams.set("limit", String(limit));
  url.searchParams.set("lat", String(AR_BIAS.lat));
  url.searchParams.set("lon", String(AR_BIAS.lon));

  const res = await fetch(url.toString(), { signal });
  if (!res.ok) throw new Error(`geocode_${res.status}`);

  const data = await res.json();
  const features = Array.isArray(data?.features) ? data.features : [];

  return features
    .map((f, idx) => {
      const props = f?.properties || {};
      const coords = f?.geometry?.coordinates;
      if (!Array.isArray(coords) || coords.length < 2) return null;
      const lng = Number(coords[0]);
      const lat = Number(coords[1]);
      if (!Number.isFinite(lat) || !Number.isFinite(lng)) return null;

      const country = normalizeText(props.country || props.countrycode || "");
      if (country && !country.includes("argentin") && country !== "ar") {
        return null;
      }

      const address = buildAddressLine(props);
      const city = String(props.city || props.locality || props.district || props.county || "").trim();
      const province = mapPhotonStateToProvince(props.state);
      const label = [address, city, province || props.state, "Argentina"]
        .filter(Boolean)
        .filter((v, i, arr) => arr.indexOf(v) === i)
        .join(", ");

      return {
        id: String(props.osm_id || `${lat},${lng},${idx}`),
        label,
        address: address || label,
        city,
        province,
        lat,
        lng,
      };
    })
    .filter(Boolean);
}
