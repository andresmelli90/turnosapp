import { Check } from "lucide-react";

/** Contenedor de cada paso: número, título y check cuando está completo. */
export function StepSection({ id, number, title, hint, done = false, current = false, children }) {
  return (
    <section
      id={id}
      aria-labelledby={`${id}-title`}
      aria-current={current ? "step" : undefined}
      className="scroll-mt-4 space-y-3"
    >
      <div className="flex items-center gap-2.5">
        <span
          aria-hidden
          className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-xs font-bold transition ${
            done ? "bg-ok-soft text-ok" : current ? "bg-accent text-accent-fg" : "bg-surface-2 text-muted"
          }`}
        >
          {done ? <Check className="h-3.5 w-3.5" /> : number}
        </span>
        <div className="min-w-0">
          <h2 id={`${id}-title`} className="text-sm font-semibold text-fg">{title}</h2>
          {hint && <p className="text-xs text-muted">{hint}</p>}
        </div>
      </div>
      {children}
    </section>
  );
}
