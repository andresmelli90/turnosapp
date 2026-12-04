import { useEffect, useId, useRef, useState } from "react";
import { Loader2, MapPin, X } from "lucide-react";
import { searchAddressSuggestions } from "../../lib/geocode";

/**
 * Calle con sugerencias Photon. Al elegir, completa address/city/province/lat/lng.
 */
export function AddressAutocomplete({
  address,
  onAddressChange,
  onPlaceSelect,
  hasCoords = false,
  onClearCoords,
  inputClassName = "",
}) {
  const listId = useId();
  const [suggestions, setSuggestions] = useState([]);
  const [open, setOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(null);
  const wrapRef = useRef(null);
  const abortRef = useRef(null);
  const skipSearchRef = useRef(false);

  useEffect(() => {
    function onDoc(e) {
      if (wrapRef.current && !wrapRef.current.contains(e.target)) setOpen(false);
    }
    document.addEventListener("mousedown", onDoc);
    return () => document.removeEventListener("mousedown", onDoc);
  }, []);

  useEffect(() => {
    if (skipSearchRef.current) {
      skipSearchRef.current = false;
      return;
    }

    const q = String(address || "").trim();
    if (q.length < 3) {
      setSuggestions([]);
      setLoading(false);
      setError(null);
      return;
    }

    const timer = setTimeout(async () => {
      abortRef.current?.abort();
      const ctrl = new AbortController();
      abortRef.current = ctrl;
      setLoading(true);
      setError(null);
      try {
        const rows = await searchAddressSuggestions(q, { signal: ctrl.signal });
        if (ctrl.signal.aborted) return;
        setSuggestions(rows);
        setOpen(rows.length > 0);
      } catch (err) {
        if (err?.name === "AbortError") return;
        setSuggestions([]);
        setError("No se pudieron cargar sugerencias. Podés completar a mano.");
      } finally {
        if (!ctrl.signal.aborted) setLoading(false);
      }
    }, 400);

    return () => {
      clearTimeout(timer);
      abortRef.current?.abort();
    };
  }, [address]);

  function pick(place) {
    skipSearchRef.current = true;
    setOpen(false);
    setSuggestions([]);
    onPlaceSelect?.(place);
  }

  return (
    <div ref={wrapRef} className="relative">
      <div className="relative">
        <input
          id="settings-address"
          type="text"
          value={address}
          onChange={(e) => onAddressChange?.(e.target.value)}
          onFocus={() => suggestions.length > 0 && setOpen(true)}
          className={inputClassName}
          placeholder="Ej. San Martín 1234, Mendoza"
          autoComplete="off"
          role="combobox"
          aria-expanded={open}
          aria-controls={listId}
          aria-autocomplete="list"
        />
        {loading && (
          <Loader2
            className="pointer-events-none absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 animate-spin text-muted"
            aria-hidden
          />
        )}
      </div>

      {open && suggestions.length > 0 && (
        <ul
          id={listId}
          role="listbox"
          className="absolute z-30 mt-1 max-h-56 w-full overflow-y-auto rounded-xl border border-line bg-surface py-1 shadow-lg"
        >
          {suggestions.map((s) => (
            <li key={s.id} role="option">
              <button
                type="button"
                className="flex w-full items-start gap-2 px-3 py-2.5 text-left text-sm hover:bg-bg"
                onClick={() => pick(s)}
              >
                <MapPin className="mt-0.5 h-3.5 w-3.5 shrink-0 text-accent-text" aria-hidden />
                <span className="min-w-0 leading-snug text-fg">{s.label}</span>
              </button>
            </li>
          ))}
        </ul>
      )}

      {error && <p className="mt-1 text-[11px] text-warn">{error}</p>}

      <div className="mt-1.5 flex flex-wrap items-center gap-2 text-[11px] text-muted">
        <span>Escribí y elegí una sugerencia para guardar la ubicación en el mapa.</span>
        {hasCoords ? (
          <span className="inline-flex items-center gap-1 rounded-lg border border-ok/30 bg-ok-soft px-2 py-0.5 font-semibold text-ok">
            <MapPin className="h-3 w-3" aria-hidden />
            Coordenadas guardadas
            {onClearCoords && (
              <button
                type="button"
                onClick={onClearCoords}
                className="ml-0.5 rounded p-0.5 hover:bg-ok/20"
                title="Quitar coordenadas"
                aria-label="Quitar coordenadas"
              >
                <X className="h-3 w-3" />
              </button>
            )}
          </span>
        ) : null}
      </div>
    </div>
  );
}
