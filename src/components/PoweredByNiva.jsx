import { BRAND_FAMILY } from "../lib/brand";

/**
 * @param {{ className?: string; variant?: "bar" | "fixed" }} props
 */
export function PoweredByNiva({ className = "", variant = "fixed" }) {
  const base =
    "select-none text-[11px] tracking-wide text-muted/65";
  const position =
    variant === "fixed"
      ? "pointer-events-none fixed bottom-1 left-3 z-10"
      : "px-4 py-1.5";

  return (
    <p className={`${base} ${position} ${className}`} aria-hidden="true">
      Powered by{" "}
      <span className="font-display font-semibold text-accent/75">
        {BRAND_FAMILY}
        <sup className="ml-px text-[0.7em] leading-none">®</sup>
      </span>
    </p>
  );
}
