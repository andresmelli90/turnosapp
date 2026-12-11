import { useEffect, useMemo, useRef } from "react";
import L from "leaflet";
import "leaflet/dist/leaflet.css";
import { formatBusinessLocation, googleMapsUrl } from "../../lib/argentinaLocations";
import { categoryLabel } from "../../lib/businessCategories";

const AR_CENTER = [-38.4, -63.6];
const AR_ZOOM = 4;

function businessIcon() {
  return L.divIcon({
    className: "",
    html: `<span style="display:block;width:16px;height:16px;border-radius:999px;background:#0d7377;border:2px solid #0c1a1f;box-shadow:0 1px 4px rgba(0,0,0,.25)"></span>`,
    iconSize: [16, 16],
    iconAnchor: [8, 8],
    popupAnchor: [0, -10],
  });
}

function userIcon() {
  return L.divIcon({
    className: "",
    html: `<span style="display:block;width:14px;height:14px;border-radius:999px;background:#3b82f6;border:2px solid #fff;box-shadow:0 0 0 3px rgba(59,130,246,.35)"></span>`,
    iconSize: [14, 14],
    iconAnchor: [7, 7],
  });
}

function popupHtml(biz) {
  const location = formatBusinessLocation(biz);
  const mapsUrl = googleMapsUrl({ ...biz, name: biz.business_name });
  const cats = Array.isArray(biz.categories)
    ? biz.categories
        .slice(0, 2)
        .map((id) => categoryLabel(id))
        .join(" · ")
    : "";
  const dist =
    Number.isFinite(Number(biz.distance_km)) && Number(biz.distance_km) >= 0
      ? Number(biz.distance_km) < 1
        ? `${Math.max(1, Math.round(Number(biz.distance_km) * 1000))} m`
        : `${Number(biz.distance_km) < 10 ? Number(biz.distance_km).toFixed(1) : Math.round(Number(biz.distance_km))} km`
      : "";

  return `
    <div style="min-width:160px;font-family:system-ui,sans-serif">
      <p style="margin:0;font-weight:800;font-size:13px;color:#0c1a1f">${escapeHtml(biz.business_name || "")}</p>
      ${location ? `<p style="margin:4px 0 0;font-size:11px;color:#5f5f68">${escapeHtml(location)}</p>` : ""}
      ${cats ? `<p style="margin:4px 0 0;font-size:10px;color:#92600a;font-weight:600">${escapeHtml(cats)}</p>` : ""}
      ${dist ? `<p style="margin:4px 0 0;font-size:10px;color:#5f5f68">${escapeHtml(dist)}</p>` : ""}
      <div style="display:flex;flex-wrap:wrap;gap:10px;margin-top:8px;align-items:center">
        <a href="/${encodeURIComponent(biz.slug || "")}?from=negocios" style="font-size:12px;font-weight:800;color:#92600a;text-decoration:underline">Pedir turno</a>
        ${
          mapsUrl
            ? `<a href="${escapeHtml(mapsUrl)}" target="_blank" rel="noopener noreferrer" style="font-size:12px;font-weight:700;color:#2563eb;text-decoration:underline">Abrir en Maps</a>`
            : ""
        }
      </div>
    </div>
  `;
}

function escapeHtml(value) {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

/**
 * Mapa OSM/Leaflet con pines de comercios que tienen lat/lng.
 */
export function DirectoryMap({ items = [], userLocation = null }) {
  const containerRef = useRef(null);
  const mapRef = useRef(null);
  const layerRef = useRef(null);

  const points = useMemo(
    () =>
      items.filter(
        (b) => Number.isFinite(Number(b.lat)) && Number.isFinite(Number(b.lng))
      ),
    [items]
  );

  useEffect(() => {
    if (!containerRef.current || mapRef.current) return;

    const map = L.map(containerRef.current, {
      scrollWheelZoom: true,
      attributionControl: true,
    }).setView(AR_CENTER, AR_ZOOM);

    L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", {
      maxZoom: 19,
      attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>',
    }).addTo(map);

    layerRef.current = L.layerGroup().addTo(map);
    mapRef.current = map;

    const ro = new ResizeObserver(() => {
      map.invalidateSize();
    });
    ro.observe(containerRef.current);

    return () => {
      ro.disconnect();
      map.remove();
      mapRef.current = null;
      layerRef.current = null;
    };
  }, []);

  useEffect(() => {
    const map = mapRef.current;
    const layer = layerRef.current;
    if (!map || !layer) return;

    layer.clearLayers();
    const bounds = [];

    if (
      userLocation &&
      Number.isFinite(Number(userLocation.lat)) &&
      Number.isFinite(Number(userLocation.lng))
    ) {
      const uLat = Number(userLocation.lat);
      const uLng = Number(userLocation.lng);
      L.marker([uLat, uLng], { icon: userIcon(), title: "Tu ubicación" })
        .bindPopup("Estás acá")
        .addTo(layer);
      bounds.push([uLat, uLng]);
    }

    const icon = businessIcon();
    for (const biz of points) {
      const lat = Number(biz.lat);
      const lng = Number(biz.lng);
      L.marker([lat, lng], { icon, title: biz.business_name || "" })
        .bindPopup(popupHtml(biz), { maxWidth: 240 })
        .addTo(layer);
      bounds.push([lat, lng]);
    }

    if (bounds.length === 1) {
      map.setView(bounds[0], 14);
    } else if (bounds.length > 1) {
      map.fitBounds(bounds, { padding: [36, 36], maxZoom: 14 });
    } else {
      map.setView(AR_CENTER, AR_ZOOM);
    }

    // Leaflet a veces necesita un tick tras montar/cambiar tamaño.
    setTimeout(() => map.invalidateSize(), 50);
  }, [points, userLocation]);

  return (
    <div className="overflow-hidden rounded-2xl border border-line bg-surface">
      <div
        ref={containerRef}
        className="h-[min(62dvh,28rem)] w-full"
        role="application"
        aria-label="Mapa de negocios"
      />
      {points.length === 0 && (
        <p className="border-t border-line px-3 py-2.5 text-center text-[11px] text-muted">
          No hay locales con ubicación en el mapa para este filtro. Probá lista o ampliá la
          búsqueda.
        </p>
      )}
      {points.length > 0 && points.length < items.length && (
        <p className="border-t border-line px-3 py-2 text-center text-[11px] text-muted">
          Mostrando {points.length} de {items.length} con coordenadas cargadas.
        </p>
      )}
    </div>
  );
}
