import { initials } from "../../lib/format";

export function StationSelector({ stations = [], selectedStationId, onSelect }) {
  const options = [{ id: null, name: "Sin preferencia" }, ...stations];
  return (
    <div role="radiogroup" aria-label="Profesional" className="flex flex-wrap gap-2">
      {options.map((st) => {
        const selected = selectedStationId === st.id;
        return (
          <button
            key={st.id ?? "any"}
            type="button"
            role="radio"
            aria-checked={selected}
            onClick={() => onSelect(st.id)}
            className={`flex min-h-10 items-center gap-2 rounded-full border py-2 pl-1.5 pr-3.5 text-xs font-medium transition ${
              selected ? "border-accent bg-accent text-accent-fg" : "border-line bg-surface text-fg hover:border-muted/50"
            }`}
          >
            <span
              aria-hidden
              className={`flex h-6 w-6 items-center justify-center rounded-full text-[10px] font-bold ${
                selected ? "bg-black/15" : "bg-surface-2 text-muted"
              }`}
            >
              {st.id === null ? "★" : initials(st.name)}
            </span>
            {st.name}
          </button>
        );
      })}
    </div>
  );
}
