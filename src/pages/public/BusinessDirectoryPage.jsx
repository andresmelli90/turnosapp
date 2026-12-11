import { useCallback, useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { ArrowRight, ExternalLink, List, LocateFixed, Map, MapPin, Search, Store, X } from "lucide-react";
import { supabase } from "../../lib/supabase";
import { AR_PROVINCES, formatBusinessLocation, googleMapsUrl } from "../../lib/argentinaLocations";
import {
  BUSINESS_CATEGORIES,
  categoryLabel,
} from "../../lib/businessCategories";
import { usePublicLightTheme } from "../../hooks/usePublicLightTheme";
import { Spinner } from "../../components/ui/Skeleton";
import { DirectoryMap } from "../../components/public/DirectoryMap";
import { PoweredByNiva } from "../../components/PoweredByNiva";
import { APP_NAME } from "../../lib/brand";

const FIELD =
  "w-full rounded-xl border border-line bg-bg px-3.5 py-3 text-sm text-fg outline-none transition focus:border-accent focus:ring-2 focus:ring-accent/15";

const RADIUS_OPTIONS = [
  { id: 10, label: "10 km" },
  { id: 25, label: "25 km" },
  { id: 50, label: "50 km" },
];

function formatDistance(km) {
  const n = Number(km);
  if (!Number.isFinite(n)) return null;
  if (n < 1) return `${Math.max(1, Math.round(n * 1000))} m`;
  return `${n < 10 ? n.toFixed(1) : Math.round(n)} km`;
}

export function BusinessDirectoryPage() {
  usePublicLightTheme();
  const [query, setQuery] = useState("");
  const [province, setProvince] = useState("");
  const [city, setCity] = useState("");
  const [category, setCategory] = useState("");
  const [debouncedQuery, setDebouncedQuery] = useState("");
  const [debouncedCity, setDebouncedCity] = useState("");
  const [nearby, setNearby] = useState(null); // { lat, lng }
  const [radiusKm, setRadiusKm] = useState(25);
  const [locating, setLocating] = useState(false);
  const [geoError, setGeoError] = useState(null);
  const [items, setItems] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [viewMode, setViewMode] = useState("list"); // "list" | "map"

  useEffect(() => {
    document.title = `Buscar negocios · ${APP_NAME}`;
  }, []);

  useEffect(() => {
    const t = setTimeout(() => setDebouncedQuery(query.trim()), 280);
    return () => clearTimeout(t);
  }, [query]);

  useEffect(() => {
    const t = setTimeout(() => setDebouncedCity(city.trim()), 280);
    return () => clearTimeout(t);
  }, [city]);

  const load = useCallback(async (q, prov, cityFilter, cat, near, radius) => {
    setLoading(true);
    setError(null);
    const { data, error: rpcErr } = await supabase.rpc("search_tenants_directory", {
      p_query: q || null,
      p_province: near ? null : prov || null,
      p_city: near ? null : cityFilter || null,
      p_lat: near?.lat ?? null,
      p_lng: near?.lng ?? null,
      p_radius_km: near ? radius : null,
      p_category: cat || null,
    });
    setLoading(false);
    if (rpcErr) {
      setItems([]);
      setError("No se pudo cargar el directorio. Intentá de nuevo.");
      return;
    }
    setItems(data ?? []);
  }, []);

  useEffect(() => {
    load(debouncedQuery, province, debouncedCity, category, nearby, radiusKm);
  }, [debouncedQuery, province, debouncedCity, category, nearby, radiusKm, load]);

  function enableNearby() {
    if (!navigator.geolocation) {
      setGeoError("Este navegador no permite ubicar tu posición.");
      return;
    }
    setLocating(true);
    setGeoError(null);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setNearby({
          lat: pos.coords.latitude,
          lng: pos.coords.longitude,
        });
        setProvince("");
        setCity("");
        setLocating(false);
      },
      (err) => {
        setLocating(false);
        setGeoError(
          err?.code === 1
            ? "Necesitamos permiso de ubicación para buscar cerca tuyo."
            : "No se pudo obtener tu ubicación. Probá de nuevo."
        );
      },
      { enableHighAccuracy: false, timeout: 12000, maximumAge: 60_000 }
    );
  }

  const hasFilters = Boolean(
    debouncedQuery ||
      category ||
      (!nearby && (province || debouncedCity)) ||
      nearby
  );

  return (
    <main className="mx-auto min-h-screen max-w-lg bg-bg px-4 py-8 text-fg sm:py-10">
      <header className="mb-6 space-y-1">
        <Link
          to="/"
          className="text-[11px] font-bold uppercase tracking-[0.14em] text-muted hover:text-fg"
        >
          {APP_NAME}
        </Link>
        <h1 className="text-xl font-bold tracking-tight sm:text-2xl">
          Buscar un negocio
        </h1>
        <p className="text-sm text-muted">
          Filtrá por zona, cercanía o nombre y pedí turno online.
        </p>
      </header>

      <div className="mb-5 space-y-2.5">
        <div className="relative">
          <Search
            className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-muted"
            aria-hidden
          />
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Nombre del local…"
            autoComplete="off"
            className={`${FIELD} pl-10`}
            aria-label="Buscar por nombre"
          />
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={nearby ? () => setNearby(null) : enableNearby}
            disabled={locating}
            className={`inline-flex min-h-10 items-center gap-1.5 rounded-xl border px-3 py-2 text-xs font-bold transition disabled:opacity-60 ${
              nearby
                ? "border-accent/40 bg-accent-soft text-accent-text"
                : "border-line bg-surface text-fg hover:border-accent/40"
            }`}
          >
            {locating ? (
              <Spinner className="h-3.5 w-3.5" />
            ) : (
              <LocateFixed className="h-3.5 w-3.5" aria-hidden />
            )}
            {nearby ? "Cerca de mí (activo)" : "Cerca de mí"}
            {nearby && <X className="h-3.5 w-3.5 opacity-70" aria-hidden />}
          </button>

          {nearby && (
            <select
              value={radiusKm}
              onChange={(e) => setRadiusKm(Number(e.target.value))}
              className="min-h-10 rounded-xl border border-line bg-surface px-3 text-xs font-bold text-fg"
              aria-label="Radio de búsqueda"
            >
              {RADIUS_OPTIONS.map((opt) => (
                <option key={opt.id} value={opt.id}>
                  {opt.label}
                </option>
              ))}
            </select>
          )}
        </div>

        {geoError && (
          <p className="text-[11px] text-warn">{geoError}</p>
        )}

        <select
          value={category}
          onChange={(e) => setCategory(e.target.value)}
          className={FIELD}
          aria-label="Rubro"
        >
          <option value="">Todos los rubros</option>
          {BUSINESS_CATEGORIES.map((c) => (
            <option key={c.id} value={c.id}>
              {c.label}
            </option>
          ))}
        </select>

        {!nearby && (
          <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
            <select
              value={province}
              onChange={(e) => setProvince(e.target.value)}
              className={FIELD}
              aria-label="Provincia"
            >
              <option value="">Toda el país</option>
              {AR_PROVINCES.map((p) => (
                <option key={p} value={p}>
                  {p}
                </option>
              ))}
            </select>
            <input
              type="search"
              value={city}
              onChange={(e) => setCity(e.target.value)}
              placeholder="Ciudad o localidad…"
              autoComplete="off"
              className={FIELD}
              aria-label="Ciudad o localidad"
            />
          </div>
        )}
      </div>

      {error && (
        <p
          role="alert"
          className="mb-4 rounded-xl border border-bad/30 bg-bad-soft px-3 py-2 text-sm text-bad"
        >
          {error}
        </p>
      )}

      {!loading && items.length > 0 && (
        <div
          className="mb-3 inline-flex rounded-xl border border-line bg-surface p-0.5"
          role="group"
          aria-label="Vista de resultados"
        >
          <button
            type="button"
            onClick={() => setViewMode("list")}
            className={`inline-flex min-h-9 items-center gap-1.5 rounded-[10px] px-3 text-xs font-bold transition ${
              viewMode === "list"
                ? "bg-accent text-accent-fg"
                : "text-muted hover:text-fg"
            }`}
            aria-pressed={viewMode === "list"}
          >
            <List className="h-3.5 w-3.5" aria-hidden />
            Lista
          </button>
          <button
            type="button"
            onClick={() => setViewMode("map")}
            className={`inline-flex min-h-9 items-center gap-1.5 rounded-[10px] px-3 text-xs font-bold transition ${
              viewMode === "map"
                ? "bg-accent text-accent-fg"
                : "text-muted hover:text-fg"
            }`}
            aria-pressed={viewMode === "map"}
          >
            <Map className="h-3.5 w-3.5" aria-hidden />
            Mapa
          </button>
        </div>
      )}

      {loading ? (
        <div className="flex justify-center py-16 text-muted">
          <Spinner className="h-5 w-5" />
        </div>
      ) : items.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-line px-4 py-12 text-center">
          <Store className="mx-auto h-8 w-8 text-muted" aria-hidden />
          <p className="mt-3 text-sm font-semibold text-fg">
            {hasFilters ? "No encontramos negocios con ese filtro" : "Todavía no hay negocios listados"}
          </p>
          <p className="mt-1 text-xs text-muted">
            {nearby
              ? "Ampliá el radio o desactivá “cerca de mí”. Solo aparecen locales con ubicación en el mapa."
              : hasFilters
                ? "Probá otro rubro, provincia, ciudad o nombre."
                : "Los comercios pueden activar el directorio y cargar su dirección con coordenadas."}
          </p>
        </div>
      ) : viewMode === "map" ? (
        <DirectoryMap items={items} userLocation={nearby} />
      ) : (
        <ul className="space-y-2.5">
          {items.map((biz) => {
            const location = formatBusinessLocation(biz);
            const distance = formatDistance(biz.distance_km);
            const cats = Array.isArray(biz.categories) ? biz.categories.slice(0, 3) : [];
            const mapsUrl = googleMapsUrl({ ...biz, name: biz.business_name });
            return (
              <li
                key={biz.id}
                className="overflow-hidden rounded-2xl border border-line bg-surface transition hover:border-accent/40 hover:shadow-sm"
              >
                <Link
                  to={`/${biz.slug}?from=negocios`}
                  className="flex items-center gap-3 p-3.5"
                >
                  {biz.logo_url ? (
                    <img
                      src={biz.logo_url}
                      alt=""
                      className="h-12 w-12 shrink-0 rounded-xl border border-line object-cover"
                    />
                  ) : (
                    <span className="inline-flex h-12 w-12 shrink-0 items-center justify-center rounded-xl bg-accent-soft text-accent-text">
                      <Store className="h-5 w-5" aria-hidden />
                    </span>
                  )}
                  <span className="min-w-0 flex-1">
                    <span className="flex items-center gap-2">
                      <span className="truncate text-sm font-extrabold text-fg">
                        {biz.business_name}
                      </span>
                      {distance && (
                        <span className="shrink-0 rounded-md bg-bg px-1.5 py-0.5 text-[10px] font-bold tabular-nums text-muted">
                          {distance}
                        </span>
                      )}
                    </span>
                    {location ? (
                      <span className="mt-0.5 flex items-center gap-1 truncate text-[11px] text-muted">
                        <MapPin className="h-3 w-3 shrink-0" aria-hidden />
                        {location}
                      </span>
                    ) : (
                      <span className="mt-0.5 block text-[11px] text-muted">/{biz.slug}</span>
                    )}
                    {cats.length > 0 && (
                      <span className="mt-1.5 flex flex-wrap gap-1">
                        {cats.map((id) => (
                          <span
                            key={id}
                            className="rounded-md border border-line bg-bg px-1.5 py-0.5 text-[10px] font-semibold text-muted"
                          >
                            {categoryLabel(id)}
                          </span>
                        ))}
                      </span>
                    )}
                  </span>
                  <span className="inline-flex shrink-0 items-center gap-1 rounded-xl bg-accent px-2.5 py-2 text-[11px] font-bold text-accent-fg">
                    Pedir turno
                    <ArrowRight className="h-3.5 w-3.5" aria-hidden />
                  </span>
                </Link>
                {mapsUrl && (
                  <div className="border-t border-line px-3.5 py-2">
                    <a
                      href={mapsUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1.5 text-[11px] font-bold text-accent-text hover:underline"
                    >
                      <ExternalLink className="h-3 w-3" aria-hidden />
                      Abrir en Google Maps
                    </a>
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      )}

      <p className="mt-8 text-center text-xs text-muted">
        ¿Tenés un código de reserva?{" "}
        <Link to="/gestionar" className="font-semibold text-accent-text underline">
          Gestionar turno
        </Link>
      </p>
      <div className="mt-6 flex justify-center">
        <PoweredByNiva variant="bar" />
      </div>
    </main>
  );
}
