import { Link } from "react-router-dom";
import { ArrowRight, ArrowUpRight } from "lucide-react";
import { LandingFlowDemo } from "../components/landing/LandingFlowDemo";
import { usePublicLightTheme } from "../hooks/usePublicLightTheme";

const steps = [
  {
    n: "01",
    title: "Configurá tu local",
    text: "Puestos, servicios, horarios y seña. En minutos quedás listo para recibir reservas.",
  },
  {
    n: "02",
    title: "Compartí tu link",
    text: "Tus clientes reservan solos desde el celular, sin app ni registro.",
  },
  {
    n: "03",
    title: "Confirmá con seña",
    text: "Mercado Pago o transferencia al alias. Menos ausencias, agenda más previsible.",
  },
];

const outcomes = [
  {
    title: "Menos huecos en la agenda",
    text: "La seña filtra reservas dudosas. Quedan los turnos que sí se cumplen.",
  },
  {
    title: "Operás el día en un panel",
    text: "Ves quién viene, qué falta acreditar y confirmás transferencias al instante.",
  },
  {
    title: "Tus clientes reservan solos",
    text: "Un link por comercio. Ellos eligen servicio, día y horario; vos atendés.",
  },
];

function ProductShowcase() {
  return (
    <div
      className="land-rise land-rise-d3 relative mx-auto w-full max-w-lg lg:mx-0 lg:max-w-none"
      aria-hidden
    >
      <div className="relative overflow-hidden rounded-[1.5rem] border border-[#d9d4c8] bg-[#fffdf8] shadow-[0_28px_60px_-36px_rgba(24,24,27,0.45)]">
        <div className="flex items-center justify-between border-b border-[#ebe6da] px-5 py-4">
          <div className="min-w-0">
            <p className="land-font-display text-[15px] font-extrabold tracking-tight text-fg">
              Barbería Norte
            </p>
            <p className="mt-0.5 text-[11px] font-medium text-muted">
              Reserva pública · sin registro
            </p>
          </div>
          <span className="rounded-lg bg-accent px-2.5 py-1 text-[10px] font-extrabold text-accent-fg">
            Online
          </span>
        </div>

        <div className="space-y-5 p-5">
          <div>
            <p className="mb-2.5 text-[10px] font-bold uppercase tracking-[0.14em] text-muted">
              Servicio
            </p>
            <div className="flex flex-wrap gap-2">
              <span className="rounded-xl bg-accent px-3.5 py-2.5 text-xs font-bold text-accent-fg">
                Corte clásico · 30 min
              </span>
              <span className="rounded-xl border border-[#e4dfd2] px-3.5 py-2.5 text-xs font-semibold text-muted">
                Barba · 20 min
              </span>
            </div>
          </div>

          <div>
            <p className="mb-2.5 text-[10px] font-bold uppercase tracking-[0.14em] text-muted">
              Horarios libres · hoy
            </p>
            <div className="grid grid-cols-3 gap-2">
              {["10:00", "10:30", "11:00", "11:30", "12:00", "16:30"].map((t, i) => (
                <span
                  key={t}
                  className={`land-mock-slot rounded-xl px-2 py-2.5 text-center text-xs font-bold tabular-nums ${
                    i === 2
                      ? "bg-fg text-white"
                      : "border border-[#e4dfd2] bg-white text-fg"
                  }`}
                  style={{ animationDelay: `${0.5 + i * 0.07}s` }}
                >
                  {t}
                </span>
              ))}
            </div>
          </div>

          <div className="flex items-center justify-between gap-3 rounded-2xl border border-accent/30 bg-accent-soft/70 px-4 py-3.5">
            <div>
              <p className="text-[11px] font-bold text-accent-text">Seña para confirmar</p>
              <p className="mt-0.5 text-sm font-extrabold text-fg">$5.000</p>
            </div>
            <p className="max-w-[9.5rem] text-right text-[11px] font-semibold leading-snug text-muted">
              Mercado Pago o transferencia
            </p>
          </div>
        </div>
      </div>
    </div>
  );
}

export function LandingPage() {
  usePublicLightTheme();

  return (
    <div className="land-font-body min-h-screen bg-[#f3f1ea] text-fg">
      <div className="land-hero-stage relative overflow-hidden">
        <div className="land-hero-grid land-fade pointer-events-none absolute inset-0" aria-hidden />

        <header className="safe-top relative z-10 mx-auto flex max-w-6xl items-center justify-between gap-3 px-4 py-5 sm:px-6">
          <p className="land-font-display text-xl font-extrabold tracking-tight sm:text-2xl">
            Turnero<span className="text-accent-text">.</span>
          </p>
          <div className="flex items-center gap-1 sm:gap-2">
            <Link
              to="/negocios"
              className="inline-flex min-h-10 items-center rounded-xl px-3 py-2 text-sm font-semibold text-muted transition hover:text-fg"
            >
              Buscar local
            </Link>
            <Link
              to="/login"
              className="inline-flex min-h-10 items-center rounded-xl px-3 py-2 text-sm font-semibold text-muted transition hover:text-fg"
            >
              Ingresar
            </Link>
            <Link
              to="/login"
              className="inline-flex min-h-10 items-center gap-1.5 rounded-xl bg-fg px-3.5 py-2 text-sm font-bold text-white transition hover:bg-zinc-800"
            >
              Empezar
              <ArrowRight className="h-4 w-4" aria-hidden />
            </Link>
          </div>
        </header>

        <section className="relative z-10 mx-auto grid min-h-[min(88dvh,860px)] max-w-6xl items-center gap-12 px-4 pb-16 pt-8 sm:gap-14 sm:px-6 sm:pb-24 sm:pt-10 lg:grid-cols-[1.08fr_0.92fr] lg:gap-10 lg:pb-28">
          <div className="max-w-xl">
            <p className="land-rise land-font-display text-[clamp(3.1rem,12vw,5.6rem)] font-extrabold leading-[0.9] tracking-[-0.04em] text-fg">
              Turnero
            </p>
            <h1 className="land-rise land-rise-d1 mt-6 text-balance text-[1.35rem] font-semibold leading-snug tracking-tight text-fg sm:text-2xl lg:text-[1.7rem]">
              Tu agenda online. Seña incluida. Menos ausencias.
            </h1>
            <p className="land-rise land-rise-d2 mt-4 max-w-md text-[15px] leading-relaxed text-muted sm:text-base">
              Ideal para barberías, peluquerías y locales con turnos. Tus clientes reservan
              solos; vos cobrás seña y manejás el día desde un solo panel.
            </p>
            <div className="land-rise land-rise-d3 mt-9 flex flex-wrap items-center gap-3">
              <Link
                to="/login"
                className="land-cta-sheen inline-flex items-center gap-2 rounded-2xl bg-accent px-6 py-3.5 text-sm font-extrabold text-accent-fg shadow-[0_14px_28px_-12px_rgba(251,191,36,0.7)] transition hover:-translate-y-0.5"
              >
                Empezar gratis
                <ArrowRight className="h-4 w-4" aria-hidden />
              </Link>
              <Link
                to="/negocios"
                className="inline-flex items-center gap-1.5 rounded-2xl border border-[#d9d4c8] bg-white/70 px-5 py-3.5 text-sm font-bold text-fg transition hover:border-accent/50"
              >
                Buscar un local
              </Link>
              <a
                href="#flujo"
                className="inline-flex items-center gap-1.5 rounded-2xl px-2 py-3.5 text-sm font-bold text-fg transition hover:text-accent-text"
              >
                Ver el flujo
                <ArrowUpRight className="h-4 w-4" aria-hidden />
              </a>
            </div>
          </div>

          <ProductShowcase />
        </section>
      </div>

      <main>
        <section
          id="flujo"
          className="border-y border-[#ddd7c8] bg-[#faf8f3] px-4 py-20 sm:px-6 sm:py-24"
        >
          <div className="mx-auto max-w-6xl">
            <div className="mx-auto mb-10 max-w-2xl text-center">
              <p className="text-[11px] font-bold uppercase tracking-[0.16em] text-accent-text">
                Producto en acción
              </p>
              <h2 className="land-font-display mt-3 text-3xl font-extrabold tracking-tight sm:text-4xl">
                Del link público al turno confirmado
              </h2>
              <p className="mt-3 text-sm leading-relaxed text-muted sm:text-base">
                Un recorrido corto del flujo real: reserva, seña por alias o Mercado Pago, y
                confirmación en tu panel.
              </p>
            </div>
            <LandingFlowDemo />
          </div>
        </section>

        <section
          id="como-funciona"
          className="mx-auto max-w-6xl px-4 py-20 sm:px-6 sm:py-24"
        >
          <p className="text-[11px] font-bold uppercase tracking-[0.16em] text-accent-text">
            Puesta en marcha
          </p>
          <h2 className="land-font-display mt-3 max-w-2xl text-3xl font-extrabold tracking-tight sm:text-4xl">
            De cero a tu primer turno confirmado
          </h2>

          <ol className="mt-12 grid gap-10 border-t border-[#ddd7c8] pt-10 sm:grid-cols-3 sm:gap-8">
            {steps.map((step) => (
              <li key={step.n} className="min-w-0">
                <span className="land-font-display text-3xl font-extrabold tabular-nums text-accent-text/70">
                  {step.n}
                </span>
                <h3 className="mt-3 text-lg font-extrabold tracking-tight text-fg">
                  {step.title}
                </h3>
                <p className="mt-2 text-sm leading-relaxed text-muted">{step.text}</p>
              </li>
            ))}
          </ol>
        </section>

        <section className="border-y border-[#ddd7c8] bg-[#faf8f3]">
          <div className="mx-auto max-w-6xl px-4 py-20 sm:px-6 sm:py-24">
            <div className="max-w-2xl">
              <p className="text-[11px] font-bold uppercase tracking-[0.16em] text-accent-text">
                Por qué Turnero
              </p>
              <h2 className="land-font-display mt-3 text-3xl font-extrabold tracking-tight sm:text-4xl">
                Hecho para locales que viven de la agenda
              </h2>
              <p className="mt-4 text-base leading-relaxed text-muted">
                No es un calendario genérico. Es el flujo completo: reserva pública, seña y
                operación del día, con la misma claridad que ves en tu panel.
              </p>
            </div>

            <div className="mt-14 grid gap-10 sm:grid-cols-3 sm:gap-8">
              {outcomes.map((item) => (
                <article key={item.title} className="min-w-0 border-t border-[#ddd7c8] pt-6">
                  <h3 className="text-base font-extrabold tracking-tight text-fg">
                    {item.title}
                  </h3>
                  <p className="mt-2 text-sm leading-relaxed text-muted">{item.text}</p>
                </article>
              ))}
            </div>
          </div>
        </section>

        <section className="mx-auto max-w-6xl px-4 py-20 sm:px-6 sm:py-28">
          <div className="relative overflow-hidden rounded-[1.75rem] bg-fg px-6 py-14 sm:px-14 sm:py-16">
            <div
              aria-hidden
              className="pointer-events-none absolute -right-16 -top-20 h-64 w-64 rounded-full bg-accent/25 blur-3xl"
            />
            <div
              aria-hidden
              className="pointer-events-none absolute -bottom-24 left-10 h-56 w-56 rounded-full bg-accent/10 blur-3xl"
            />
            <div className="relative max-w-2xl">
              <h2 className="land-font-display text-3xl font-extrabold tracking-tight text-white sm:text-4xl">
                Empezá hoy. Tu link de reservas puede estar activo esta semana.
              </h2>
              <p className="mt-4 max-w-lg text-sm leading-relaxed text-zinc-400 sm:text-base">
                Creá la cuenta, configurá el local y compartí el enlace. Tus clientes ya pueden
                sacar turno y señar.
              </p>
              <Link
                to="/login"
                className="mt-9 inline-flex items-center gap-2 rounded-2xl bg-accent px-6 py-3.5 text-sm font-extrabold text-accent-fg transition hover:-translate-y-0.5"
              >
                Crear cuenta gratis
                <ArrowRight className="h-4 w-4" aria-hidden />
              </Link>
            </div>
          </div>
        </section>
      </main>

      <footer className="border-t border-[#ddd7c8] px-4 py-10 sm:px-6">
        <div className="mx-auto flex max-w-6xl flex-col items-start justify-between gap-4 sm:flex-row sm:items-center">
          <p className="land-font-display text-sm font-extrabold tracking-tight">
            Turnero<span className="text-accent-text">.</span>
          </p>
          <div className="flex flex-col items-start gap-2 sm:items-end">
            <Link
              to="/gestionar"
              className="text-xs font-bold text-accent-text underline-offset-2 hover:underline"
            >
              ¿Ya reservaste? Gestionar mi reserva
            </Link>
            <p className="text-xs font-medium text-muted">
              Agenda online · Señas · Mercado Pago o alias · Panel en vivo
            </p>
          </div>
        </div>
      </footer>
    </div>
  );
}
