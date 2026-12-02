import { Link } from "react-router-dom";
import {
  ArrowRight,
  Bell,
  CalendarDays,
  CreditCard,
  Link2,
  Mail,
  ShieldCheck,
  Sparkles,
} from "lucide-react";
import { usePublicLightTheme } from "../hooks/usePublicLightTheme";

const steps = [
  {
    n: "01",
    title: "Armá tu local",
    text: "Cargá puestos, servicios, precios y horarios de atención en minutos.",
  },
  {
    n: "02",
    title: "Compartí tu link",
    text: "Tus clientes reservan en /tu-slug sin crear cuenta ni descargar app.",
  },
  {
    n: "03",
    title: "Confirmá con seña",
    text: "Cobrá seña con Mercado Pago, avisá por email y reducí ausencias.",
  },
];

const benefits = [
  {
    icon: Link2,
    title: "Link público por comercio",
    text: "Cada local tiene su agenda online. El cliente elige servicio, día y horario.",
  },
  {
    icon: CalendarDays,
    title: "Agenda por puestos",
    text: "Varios profesionales o sillones en paralelo. El panel se actualiza en vivo.",
  },
  {
    icon: CreditCard,
    title: "Señas con Mercado Pago",
    text: "Pedí seña para confirmar. El pago se valida en el servidor, no en el navegador.",
  },
  {
    icon: Mail,
    title: "Emails automáticos",
    text: "Confirmación al reservar, recordatorio el día anterior y aviso si cancelás.",
  },
  {
    icon: Bell,
    title: "Recordatorios WhatsApp",
    text: "Desde el panel abrís WhatsApp prearmado para avisar turnos del día.",
  },
  {
    icon: ShieldCheck,
    title: "Datos protegidos",
    text: "La agenda pública no expone datos personales. La reserva se valida en Postgres.",
  },
];

function ProductMock() {
  return (
    <div
      className="land-rise land-rise-d3 relative mx-auto w-full max-w-md lg:mx-0 lg:max-w-none"
      aria-hidden
    >
      <div className="land-mock-glow pointer-events-none absolute -inset-6 rounded-[2rem] bg-accent/20 blur-2xl" />
      <div className="relative overflow-hidden rounded-[1.75rem] border border-line bg-surface shadow-[0_30px_80px_-28px_rgba(24,24,27,0.35)]">
        <div className="flex items-center justify-between border-b border-line px-4 py-3">
          <div>
            <p className="land-font-display text-sm font-bold tracking-tight text-fg">
              Barbería Norte
            </p>
            <p className="text-[11px] text-muted">Reservá en menos de un minuto</p>
          </div>
          <span className="rounded-lg bg-accent-soft px-2 py-1 text-[10px] font-bold text-accent-text">
            Hoy
          </span>
        </div>

        <div className="space-y-4 p-4">
          <div>
            <p className="mb-2 text-[11px] font-semibold uppercase tracking-wide text-muted">
              Servicio
            </p>
            <div className="flex flex-wrap gap-2">
              <span className="rounded-xl bg-accent px-3 py-2 text-xs font-bold text-accent-fg">
                Corte · 30 min
              </span>
              <span className="rounded-xl border border-line px-3 py-2 text-xs font-medium text-muted">
                Barba · 20 min
              </span>
            </div>
          </div>

          <div>
            <p className="mb-2 text-[11px] font-semibold uppercase tracking-wide text-muted">
              Horarios libres
            </p>
            <div className="grid grid-cols-3 gap-2">
              {["10:00", "10:30", "11:00", "11:30", "12:00", "12:30"].map((t, i) => (
                <span
                  key={t}
                  className={`land-mock-slot rounded-xl px-2 py-2.5 text-center text-xs font-semibold tabular-nums ${
                    i === 2
                      ? "bg-accent text-accent-fg shadow-sm shadow-accent/30"
                      : "border border-line bg-bg text-fg"
                  }`}
                  style={{ animationDelay: `${0.45 + i * 0.06}s` }}
                >
                  {t}
                </span>
              ))}
            </div>
          </div>

          <div className="rounded-2xl border border-accent/25 bg-accent-soft/60 px-3.5 py-3">
            <p className="text-[11px] font-semibold text-accent-text">Seña para confirmar</p>
            <p className="mt-0.5 text-sm font-bold text-fg">$5.000 · Mercado Pago</p>
          </div>
        </div>
      </div>
    </div>
  );
}

export function LandingPage() {
  usePublicLightTheme();

  return (
    <div className="land-font-body min-h-screen bg-bg text-fg">
      <div className="land-hero-glow relative overflow-hidden">
        <header className="safe-top relative z-10 mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-2 px-4 py-4 sm:px-6 sm:py-5">
          <p className="land-font-display text-xl font-extrabold tracking-tight sm:text-2xl">
            Turnero
            <span className="text-accent-text">.</span>
          </p>
          <div className="flex items-center gap-1.5 sm:gap-2">
            <Link
              to="/login"
              className="inline-flex min-h-10 items-center rounded-xl px-3 py-2 text-sm font-semibold text-muted transition hover:text-fg"
            >
              Ingresar
            </Link>
            <Link
              to="/login"
              className="inline-flex min-h-10 items-center gap-1.5 rounded-xl bg-accent px-3 py-2 text-sm font-bold text-accent-fg transition hover:-translate-y-0.5 hover:shadow-md hover:shadow-accent/25 sm:px-3.5"
            >
              <span className="sm:hidden">Crear</span>
              <span className="hidden sm:inline">Crear cuenta</span>
              <ArrowRight className="h-4 w-4" aria-hidden />
            </Link>
          </div>
        </header>

        {/* Hero: una sola composición */}
        <section className="relative z-10 mx-auto grid max-w-6xl items-center gap-10 px-4 pb-14 pt-6 sm:gap-12 sm:px-6 sm:pb-24 sm:pt-12 lg:grid-cols-[1.05fr_0.95fr] lg:gap-16 lg:pb-28">
          <div className="max-w-xl">
            <p className="land-rise land-font-display text-[clamp(2.25rem,10vw,4.75rem)] font-extrabold leading-[0.95] tracking-tight text-fg">
              Turnero
            </p>
            <h1 className="land-rise land-rise-d1 mt-5 text-balance text-xl font-semibold leading-snug text-fg sm:text-2xl">
              Agenda online con seña. Menos ausencias, más turnos confirmados.
            </h1>
            <p className="land-rise land-rise-d2 mt-4 max-w-md text-base leading-relaxed text-muted sm:text-lg">
              Tus clientes reservan solos. Vos cobrás seña, recibís avisos y manejás el día
              desde un solo panel.
            </p>
            <div className="land-rise land-rise-d3 mt-8 flex flex-wrap gap-3">
              <Link
                to="/login"
                className="inline-flex items-center gap-2 rounded-2xl bg-accent px-5 py-3.5 text-sm font-bold text-accent-fg shadow-lg shadow-accent/25 transition hover:-translate-y-0.5 hover:shadow-xl hover:shadow-accent/30"
              >
                Empezar gratis
                <ArrowRight className="h-4 w-4" aria-hidden />
              </Link>
              <a
                href="#como-funciona"
                className="inline-flex items-center rounded-2xl border border-line bg-surface/80 px-5 py-3.5 text-sm font-semibold text-fg backdrop-blur-sm transition hover:bg-surface"
              >
                Cómo funciona
              </a>
            </div>
          </div>

          <ProductMock />
        </section>
      </div>

      <main>
        <section
          id="como-funciona"
          className="mx-auto max-w-6xl px-4 py-16 sm:px-6 sm:py-20"
        >
          <p className="text-xs font-bold uppercase tracking-[0.14em] text-accent-text">
            En 3 pasos
          </p>
          <h2 className="land-font-display mt-2 text-3xl font-extrabold tracking-tight sm:text-4xl">
            Cómo funciona
          </h2>
          <p className="mt-3 max-w-xl text-muted">
            Del alta del local al primer turno confirmado, sin complicaciones.
          </p>

          <ol className="mt-10 grid gap-8 sm:grid-cols-3 sm:gap-6">
            {steps.map((step) => (
              <li key={step.n} className="relative">
                <span className="land-font-display text-4xl font-extrabold text-accent/50">
                  {step.n}
                </span>
                <h3 className="mt-2 text-lg font-bold text-fg">{step.title}</h3>
                <p className="mt-1.5 text-sm leading-relaxed text-muted">{step.text}</p>
              </li>
            ))}
          </ol>
        </section>

        <section className="border-y border-line bg-surface">
          <div className="mx-auto max-w-6xl px-4 py-16 sm:px-6 sm:py-20">
            <div className="max-w-2xl">
              <p className="inline-flex items-center gap-1.5 text-xs font-bold uppercase tracking-[0.14em] text-accent-text">
                <Sparkles className="h-3.5 w-3.5" aria-hidden />
                Todo en un lugar
              </p>
              <h2 className="land-font-display mt-2 text-3xl font-extrabold tracking-tight sm:text-4xl">
                Hecho para locales con agenda diaria
              </h2>
              <p className="mt-3 text-muted">
                Barberías, peluquerías, centros de estética y cualquier comercio con puestos
                de atención. Turnero concentra reserva, seña y operación del día.
              </p>
            </div>

            <div className="mt-12 grid gap-x-10 gap-y-10 sm:grid-cols-2 lg:grid-cols-3">
              {benefits.map(({ icon: Icon, title, text }) => (
                <article key={title} className="min-w-0">
                  <Icon className="h-5 w-5 text-accent-text" aria-hidden />
                  <h3 className="mt-3 text-base font-bold text-fg">{title}</h3>
                  <p className="mt-1.5 text-sm leading-relaxed text-muted">{text}</p>
                </article>
              ))}
            </div>
          </div>
        </section>

        <section className="mx-auto max-w-6xl px-4 py-16 sm:px-6 sm:py-24">
          <div className="relative overflow-hidden rounded-[2rem] bg-fg px-6 py-12 text-center sm:px-12 sm:py-16">
            <div
              aria-hidden
              className="pointer-events-none absolute inset-0 bg-[radial-gradient(ellipse_at_top,_rgba(251,191,36,0.22),_transparent_55%)]"
            />
            <div className="relative">
              <h2 className="land-font-display text-3xl font-extrabold tracking-tight text-white sm:text-4xl">
                Empezá hoy con tu link de reservas
              </h2>
              <p className="mx-auto mt-3 max-w-lg text-sm leading-relaxed text-zinc-400 sm:text-base">
                Creá tu cuenta, configurá el local y compartí el enlace. Tus clientes ya pueden
                sacar turno.
              </p>
              <Link
                to="/login"
                className="mt-8 inline-flex items-center gap-2 rounded-2xl bg-accent px-6 py-3.5 text-sm font-bold text-accent-fg transition hover:-translate-y-0.5 hover:shadow-lg hover:shadow-accent/30"
              >
                Crear cuenta gratis
                <ArrowRight className="h-4 w-4" aria-hidden />
              </Link>
            </div>
          </div>
        </section>
      </main>

      <footer className="border-t border-line px-4 py-8 sm:px-6">
        <div className="mx-auto flex max-w-6xl flex-col items-start justify-between gap-3 sm:flex-row sm:items-center">
          <p className="land-font-display text-sm font-bold tracking-tight">
            Turnero<span className="text-accent-text">.</span>
          </p>
          <p className="text-xs text-muted">
            Agenda online · Señas · Emails · Panel en tiempo real
          </p>
        </div>
      </footer>
    </div>
  );
}
