import { Link } from "react-router-dom";
import { LandingFlowDemo } from "../components/landing/LandingFlowDemo";
import { usePublicLightTheme } from "../hooks/usePublicLightTheme";
import { APP_NAME, APP_TAGLINE, BRAND_FAMILY_MARK } from "../lib/brand";

const features = [
  {
    title: "Menos huecos en la agenda",
    body: "La seña filtra reservas dudosas. Quedan los turnos que sí se cumplen.",
  },
  {
    title: "Operás el día en un panel",
    body: "Ves quién viene, qué falta acreditar y confirmás transferencias al instante.",
  },
  {
    title: "Tus clientes reservan solos",
    body: "Un link por comercio. Ellos eligen servicio, día y horario; vos atendés.",
  },
];

const steps = [
  {
    step: "1",
    title: "Configurá tu local",
    body: "Puestos, servicios, horarios y seña. En minutos quedás listo para recibir reservas.",
  },
  {
    step: "2",
    title: "Compartí tu link",
    body: "Tus clientes reservan solos desde el celular, sin app ni registro.",
  },
  {
    step: "3",
    title: "Confirmá con seña",
    body: "Mercado Pago o transferencia al alias. Menos ausencias, agenda más previsible.",
  },
];

function BookingHeroVisual() {
  return (
    <div className="landing-pos relative w-full min-w-0" aria-hidden="true">
      <div className="landing-pos-frame relative mx-auto w-full max-w-xl lg:max-w-none">
        <div className="landing-pos-glow absolute -inset-6 rounded-[2rem] opacity-70" />
        <div className="relative overflow-hidden rounded-3xl border border-white/20 bg-ink/40 shadow-panel backdrop-blur-sm">
          <div className="flex items-center justify-between border-b border-white/10 px-4 py-3">
            <div className="min-w-0">
              <p className="font-display text-sm font-bold text-cream">Barbería Norte</p>
              <p className="text-[11px] font-medium text-cream/65">Reserva pública · sin registro</p>
            </div>
            <span className="rounded-full bg-accent/40 px-2.5 py-0.5 text-[11px] font-semibold text-cream">
              Online
            </span>
          </div>

          <div className="space-y-4 p-3 sm:p-4">
            <div>
              <p className="mb-2 text-[10px] font-semibold uppercase tracking-[0.12em] text-cream/55">
                Servicio
              </p>
              <div className="flex flex-wrap gap-2">
                <span className="landing-pos-tile rounded-xl bg-accent px-3 py-2.5 text-xs font-bold text-accent-fg">
                  Corte clásico · 30 min
                </span>
                <span
                  className="landing-pos-tile rounded-xl border border-white/15 bg-white/10 px-3 py-2.5 text-xs font-semibold text-cream/80"
                  style={{ animationDelay: "0.12s" }}
                >
                  Barba · 20 min
                </span>
              </div>
            </div>

            <div>
              <p className="mb-2 text-[10px] font-semibold uppercase tracking-[0.12em] text-cream/55">
                Horarios libres · hoy
              </p>
              <div className="grid grid-cols-3 gap-2">
                {["10:00", "10:30", "11:00", "11:30", "12:00", "16:30"].map((t, i) => (
                  <span
                    key={t}
                    className={`landing-pos-tile rounded-xl px-2 py-2.5 text-center text-xs font-bold tabular-nums ${
                      i === 2
                        ? "bg-cream text-ink"
                        : "border border-white/15 bg-white/10 text-cream"
                    }`}
                    style={{ animationDelay: `${0.12 * i}s` }}
                  >
                    {t}
                  </span>
                ))}
              </div>
            </div>

            <div className="flex items-center justify-between gap-3 rounded-xl border border-white/15 bg-paper/95 px-3.5 py-3 text-ink">
              <div>
                <p className="text-[11px] font-semibold text-muted">Seña para confirmar</p>
                <p className="font-display text-xl font-bold tracking-tight text-accent">$5.000</p>
              </div>
              <p className="max-w-[8.5rem] text-right text-[11px] font-medium leading-snug text-muted">
                Mercado Pago o transferencia
              </p>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

export function LandingPage() {
  usePublicLightTheme();

  return (
    <div className="landing min-h-dvh bg-bg text-ink">
      <header className="landing-nav absolute inset-x-0 top-0 z-20 flex items-center justify-between px-5 py-4 sm:px-8">
        <p className="font-display text-xl font-bold tracking-tight text-cream sm:text-2xl">
          {APP_NAME}
        </p>
        <div className="flex items-center gap-2">
          <Link
            to="/negocios"
            className="hidden min-h-10 items-center rounded-xl px-3 py-2 text-sm font-semibold text-cream/80 transition hover:text-cream sm:inline-flex"
          >
            Buscar local
          </Link>
          <Link
            to="/login"
            className="inline-flex min-h-10 items-center justify-center rounded-xl border border-white/25 bg-white/10 px-3.5 py-2.5 text-sm font-bold text-cream transition hover:border-cream"
          >
            Ingresar
          </Link>
          <Link
            to="/login"
            className="hidden min-h-10 items-center justify-center rounded-xl bg-accent px-3.5 py-2.5 text-sm font-bold text-accent-fg transition hover:bg-accent-dark sm:inline-flex"
          >
            Empezar gratis
          </Link>
        </div>
      </header>

      <section className="landing-hero relative isolate min-h-dvh overflow-hidden pt-20 sm:pt-24">
        <div className="landing-hero-bg absolute inset-0 -z-10" aria-hidden="true" />

        <div className="mx-auto grid min-h-[calc(100dvh-5rem)] w-full max-w-6xl items-center gap-8 px-5 py-10 sm:px-8 lg:grid-cols-[minmax(0,0.95fr)_minmax(0,1.05fr)] lg:gap-10 lg:py-14">
          <div className="landing-hero-copy relative z-10 max-w-xl lg:max-w-none">
            <p className="font-display text-4xl font-bold tracking-tight text-cream sm:text-6xl lg:text-7xl">
              {APP_NAME}
            </p>
            <h1 className="mt-4 text-2xl font-semibold tracking-tight text-cream sm:text-3xl lg:text-4xl">
              Tu agenda online. Seña incluida. Menos ausencias.
            </h1>
            <p className="mt-3 max-w-md text-base text-cream/80 sm:text-lg">
              {APP_TAGLINE}. Ideal para barberías, peluquerías y locales con turnos.
            </p>
            <div className="mt-7 flex flex-wrap gap-3">
              <Link
                to="/login"
                className="inline-flex min-w-[10.5rem] items-center justify-center rounded-xl bg-accent px-5 py-3 text-base font-bold text-accent-fg transition hover:bg-accent-dark"
              >
                Empezar gratis
              </Link>
              <Link
                to="/negocios"
                className="inline-flex min-w-[10.5rem] items-center justify-center rounded-xl border border-white/30 bg-white/10 px-5 py-3 text-base font-bold text-cream transition hover:border-cream"
              >
                Buscar un local
              </Link>
            </div>
          </div>

          <BookingHeroVisual />
        </div>
      </section>

      <section className="landing-section mx-auto max-w-6xl px-5 py-16 sm:px-8 sm:py-24">
        <h2 className="font-display text-3xl font-bold tracking-tight sm:text-4xl">
          Hecho para locales que viven de la agenda
        </h2>
        <p className="mt-3 max-w-2xl text-muted sm:text-lg">
          No es un calendario genérico. Es el flujo completo: reserva pública, seña y operación
          del día.
        </p>
        <ul className="mt-10 grid gap-8 sm:grid-cols-3">
          {features.map((item) => (
            <li key={item.title} className="landing-reveal border-t border-line pt-5">
              <h3 className="text-lg font-bold tracking-tight">{item.title}</h3>
              <p className="mt-2 text-sm leading-relaxed text-muted sm:text-base">{item.body}</p>
            </li>
          ))}
        </ul>
      </section>

      <section className="border-y border-line bg-cream/60">
        <div className="landing-section mx-auto max-w-6xl px-5 py-16 sm:px-8 sm:py-20">
          <h2 className="font-display text-3xl font-bold tracking-tight sm:text-4xl">
            De cero a tu primer turno confirmado
          </h2>
          <p className="mt-3 max-w-xl text-muted sm:text-lg">
            Tres pasos para tener tu link de reservas activo.
          </p>
          <ol className="mt-10 grid gap-8 sm:grid-cols-3">
            {steps.map((item) => (
              <li key={item.step} className="landing-reveal">
                <span className="font-display text-4xl font-bold text-accent">{item.step}</span>
                <h3 className="mt-2 text-lg font-bold tracking-tight">{item.title}</h3>
                <p className="mt-2 text-sm leading-relaxed text-muted sm:text-base">{item.body}</p>
              </li>
            ))}
          </ol>
        </div>
      </section>

      <section id="flujo" className="landing-section mx-auto max-w-6xl scroll-mt-8 px-5 py-16 sm:px-8 sm:py-24">
        <h2 className="font-display text-3xl font-bold tracking-tight sm:text-4xl">
          Del link público al turno confirmado
        </h2>
        <p className="mt-3 max-w-xl text-muted sm:text-lg">
          Reserva, seña por alias o Mercado Pago, y confirmación en tu panel.
        </p>
        <div className="landing-reveal mt-10">
          <LandingFlowDemo />
        </div>
      </section>

      <section className="landing-cta relative overflow-hidden border-t border-line">
        <div className="landing-cta-bg absolute inset-0" aria-hidden="true" />
        <div className="relative mx-auto flex max-w-6xl flex-col items-start gap-5 px-5 py-16 sm:px-8 sm:py-20">
          <p className="font-display text-3xl font-bold tracking-tight text-cream sm:text-5xl">
            Empezá hoy. Tu link puede estar activo esta semana.
          </p>
          <p className="max-w-lg text-cream/80 sm:text-lg">
            Unite a {BRAND_FAMILY_MARK}: {APP_NAME} para la agenda del local. Creá la cuenta,
            configurá y compartí el enlace.
          </p>
          <div className="flex flex-wrap gap-3">
            <Link
              to="/login"
              className="inline-flex items-center justify-center rounded-xl bg-cream px-5 py-3 font-bold text-accent-dark transition hover:bg-white"
            >
              Empezar gratis
            </Link>
            <Link
              to="/login"
              className="inline-flex items-center justify-center rounded-xl border border-white/30 bg-transparent px-5 py-3 font-bold text-cream transition hover:border-cream"
            >
              Ya tengo cuenta
            </Link>
          </div>
        </div>
      </section>

      <footer className="border-t border-line px-5 py-8 text-sm text-muted sm:px-8">
        <div className="mx-auto flex max-w-6xl flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <p className="font-display text-base font-bold text-ink">{APP_NAME}</p>
          <p>
            {BRAND_FAMILY_MARK} · {APP_TAGLINE}
          </p>
          <div className="flex flex-col gap-1 sm:items-end">
            <Link to="/gestionar" className="text-accent-text hover:underline">
              ¿Ya reservaste? Gestionar mi reserva
            </Link>
            <Link to="/login" className="text-accent hover:underline">
              Entrar al sistema
            </Link>
          </div>
        </div>
      </footer>
    </div>
  );
}
