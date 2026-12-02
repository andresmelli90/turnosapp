import { useCallback } from "react";

/**
 * Navegación por flechas en radiogroups (WAI-ARIA).
 * ids: lista ordenada de valores; current: valor seleccionado; onSelect(id).
 */
export function useRadioKeyboard(ids, current, onSelect) {
  return useCallback(
    (event) => {
      if (!ids.length) return;
      const key = event.key;
      if (!["ArrowDown", "ArrowUp", "ArrowLeft", "ArrowRight", "Home", "End", " "].includes(key)) return;
      event.preventDefault();

      const idx = Math.max(0, ids.indexOf(current));
      let next = idx;
      if (key === "Home") next = 0;
      else if (key === "End") next = ids.length - 1;
      else if (key === "ArrowDown" || key === "ArrowRight") next = (idx + 1) % ids.length;
      else if (key === "ArrowUp" || key === "ArrowLeft") next = (idx - 1 + ids.length) % ids.length;
      else if (key === " ") {
        onSelect(ids[idx] ?? ids[0]);
        return;
      }
      onSelect(ids[next]);
    },
    [ids, current, onSelect]
  );
}
