/**
 * Alerta tipo “llegó un pedido al local”: varias notas fuertes y claras.
 * (Inspirado en el estilo de apps de delivery; no es el audio original de ninguna marca.)
 */

let sharedCtx = null;

function getCtx() {
  if (typeof window === "undefined") return null;
  const AC = window.AudioContext || window.webkitAudioContext;
  if (!AC) return null;
  if (!sharedCtx) sharedCtx = new AC();
  return sharedCtx;
}

function beep(ctx, { freq, start, duration, gain = 0.18, type = "square" }) {
  const osc = ctx.createOscillator();
  const g = ctx.createGain();
  const filter = ctx.createBiquadFilter();
  filter.type = "lowpass";
  filter.frequency.value = 2800;

  osc.type = type;
  osc.frequency.value = freq;

  // Ataque rápido + cola corta = “ding” de mostrador
  g.gain.setValueAtTime(0.0001, start);
  g.gain.exponentialRampToValueAtTime(gain, start + 0.012);
  g.gain.exponentialRampToValueAtTime(gain * 0.55, start + duration * 0.45);
  g.gain.exponentialRampToValueAtTime(0.0001, start + duration);

  osc.connect(filter);
  filter.connect(g);
  g.connect(ctx.destination);
  osc.start(start);
  osc.stop(start + duration + 0.03);
}

/** Alerta de nuevo turno / seña (estilo pedido en local). */
export function playNotifyChime(kind = "created") {
  try {
    const ctx = getCtx();
    if (!ctx) return;

    const run = () => {
      const t0 = ctx.currentTime + 0.02;

      if (kind === "paid") {
        // Dos pares ascendentes (confirmación de pago)
        const pattern = [
          { freq: 880, at: 0, dur: 0.11 },
          { freq: 1174.7, at: 0.13, dur: 0.16 },
          { freq: 880, at: 0.38, dur: 0.11 },
          { freq: 1174.7, at: 0.51, dur: 0.2 },
        ];
        for (const p of pattern) {
          beep(ctx, {
            freq: p.freq,
            start: t0 + p.at,
            duration: p.dur,
            gain: 0.16,
            type: "square",
          });
        }
        return;
      }

      // Nuevo pedido: tres “dings” graves→agudos, bien audibles
      const pattern = [
        { freq: 784, at: 0, dur: 0.14 },
        { freq: 988, at: 0.18, dur: 0.14 },
        { freq: 1318.5, at: 0.36, dur: 0.22 },
        // eco corto para que no pase desapercibido
        { freq: 1318.5, at: 0.72, dur: 0.18 },
      ];
      for (const p of pattern) {
        beep(ctx, {
          freq: p.freq,
          start: t0 + p.at,
          duration: p.dur,
          gain: 0.2,
          type: "square",
        });
      }
    };

    if (ctx.state === "suspended") {
      ctx.resume().then(run).catch(() => {});
    } else {
      run();
    }
  } catch {
    /* autoplay / audio bloqueado */
  }
}
