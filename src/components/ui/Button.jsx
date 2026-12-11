const variants = {
  primary:
    "bg-accent text-accent-fg shadow-sm hover:bg-accent-dark focus-visible:ring-accent/60",
  secondary:
    "border border-line bg-surface text-fg shadow-panel hover:bg-surface-2 focus-visible:ring-accent/40",
  ghost:
    "text-fg hover:bg-surface-2 focus-visible:ring-accent/40",
  danger:
    "border border-bad/30 bg-bad-soft text-bad hover:border-bad/50 focus-visible:ring-bad/40",
};

export function Button({
  variant = "primary",
  className = "",
  type = "button",
  disabled,
  children,
  ...props
}) {
  return (
    <button
      type={type}
      disabled={disabled}
      className={`inline-flex min-h-10 items-center justify-center gap-2 rounded-xl px-4 py-2.5 text-sm font-bold transition focus-visible:outline-none focus-visible:ring-2 disabled:cursor-not-allowed disabled:opacity-50 ${variants[variant] || variants.primary} ${className}`}
      {...props}
    >
      {children}
    </button>
  );
}
