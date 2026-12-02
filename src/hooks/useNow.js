import { useEffect, useState } from "react";

/** Reloj que se actualiza cada minuto (para marcar turnos "en curso" y "próximo"). */
export function useNow(intervalMs = 60_000) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), intervalMs);
    return () => clearInterval(id);
  }, [intervalMs]);
  return now;
}
