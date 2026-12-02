const fieldCls =
  "w-full rounded-xl border border-line bg-bg px-3.5 py-2.5 text-sm text-fg transition placeholder:text-muted/70 focus:border-accent focus:outline-none focus:ring-2 focus:ring-accent/15 disabled:cursor-not-allowed disabled:opacity-60";

export function Input({ id, label, hint, error, className = "", ...props }) {
  return (
    <div className="space-y-1.5">
      {label && (
        <label htmlFor={id} className="block text-xs font-semibold text-fg">
          {label}
        </label>
      )}
      <input
        id={id}
        aria-invalid={error ? true : undefined}
        aria-describedby={error ? `${id}-error` : hint ? `${id}-hint` : undefined}
        className={`${fieldCls} ${error ? "border-bad" : ""} ${className}`}
        {...props}
      />
      {hint && !error && (
        <p id={`${id}-hint`} className="text-[11px] text-muted">
          {hint}
        </p>
      )}
      {error && (
        <p id={`${id}-error`} role="alert" className="text-[11px] text-bad">
          {error}
        </p>
      )}
    </div>
  );
}

export function Select({ id, label, hint, className = "", children, ...props }) {
  return (
    <div className="space-y-1.5">
      {label && (
        <label htmlFor={id} className="block text-xs font-semibold text-fg">
          {label}
        </label>
      )}
      <select id={id} className={`${fieldCls} ${className}`} {...props}>
        {children}
      </select>
      {hint && <p className="text-[11px] text-muted">{hint}</p>}
    </div>
  );
}

export { fieldCls };
