export function Skeleton({ className = "" }) {
  return <div aria-hidden className={`skeleton ${className}`} />;
}

export function Spinner({ className = "h-4 w-4" }) {
  return <span aria-hidden className={`inline-block animate-spin rounded-full border-2 border-current border-t-transparent ${className}`} />;
}

/** Pantalla de carga con la forma de la página pública (evita el salto de layout). */
export function BookingSkeleton() {
  return (
    <div className="mx-auto max-w-md space-y-6 px-4 pt-6" role="status" aria-label="Cargando agenda">
      <div className="flex items-center gap-3">
        <Skeleton className="h-12 w-12 rounded-2xl" />
        <div className="space-y-2"><Skeleton className="h-4 w-40" /><Skeleton className="h-3 w-28" /></div>
      </div>
      <Skeleton className="h-20" /><Skeleton className="h-20" /><Skeleton className="h-16" />
      <div className="grid grid-cols-3 gap-2">{Array.from({ length: 6 }, (_, i) => <Skeleton key={i} className="h-11" />)}</div>
    </div>
  );
}

export function DashboardSkeleton() {
  return (
    <div className="mx-auto max-w-7xl space-y-5 px-4 py-5" role="status" aria-label="Cargando panel">
      <div className="grid gap-3 sm:grid-cols-3">{Array.from({ length: 3 }, (_, i) => <Skeleton key={i} className="h-20" />)}</div>
      <Skeleton className="h-14" />
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">{Array.from({ length: 4 }, (_, i) => <Skeleton key={i} className="h-72" />)}</div>
    </div>
  );
}
