import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { Lock, Mail, Store, ArrowRight } from "lucide-react";
import { supabase } from "../../lib/supabase";
import { Spinner } from "../../components/ui/Skeleton";
import { PoweredByNiva } from "../../components/PoweredByNiva";
import { APP_NAME, APP_TAGLINE } from "../../lib/brand";
import { usePublicLightTheme } from "../../hooks/usePublicLightTheme";

const INPUT_CLASS =
  "w-full rounded-xl border border-line bg-bg px-3.5 py-2.5 text-sm text-fg placeholder:text-muted/70 focus:border-accent focus:outline-none focus:ring-2 focus:ring-accent/15";
const INPUT_ICON_CLASS = `${INPUT_CLASS} pl-10`;

const PRIMARY_BTN =
  "w-full inline-flex items-center justify-center gap-2 rounded-xl bg-accent px-4 py-2.5 text-sm font-bold text-accent-fg disabled:opacity-50";

function slugify(text) {
  return text
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 40);
}

export function LoginPage() {
  usePublicLightTheme();
  const navigate = useNavigate();

  const [mode, setMode] = useState("login");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [businessName, setBusinessName] = useState("");
  const [phone, setPhone] = useState("");

  const [userId, setUserId] = useState(null);
  const [checkingSession, setCheckingSession] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState(null);
  const [infoMsg, setInfoMsg] = useState(null);

  async function checkUserAndTenant(currentUser) {
    if (!currentUser) {
      setCheckingSession(false);
      return;
    }

    setUserId(currentUser.id);

    const { data: tenant, error } = await supabase
      .from("tenants")
      .select("id")
      .eq("user_id", currentUser.id)
      .maybeSingle();

    if (!error && tenant) {
      navigate("/admin", { replace: true });
      return;
    }

    setMode("onboarding");
    setCheckingSession(false);
  }

  useEffect(() => {
    let active = true;

    supabase.auth.getUser().then(({ data }) => {
      if (active) checkUserAndTenant(data?.user ?? null);
    });

    const { data: listener } = supabase.auth.onAuthStateChange((_event, session) => {
      if (active) checkUserAndTenant(session?.user ?? null);
    });

    return () => {
      active = false;
      listener.subscription.unsubscribe();
    };
  }, []);

  async function bootstrapTenantForUser(uid, nameInput, phoneInput) {
    const cleanName = nameInput.trim();
    const baseSlug = slugify(cleanName) || "mi-comercio";

    let createdTenant = null;

    for (let attempt = 0; attempt < 5; attempt++) {
      const uniqueSlug = `${baseSlug}-${Math.floor(100 + Math.random() * 900)}`;

      const { data, error: insertErr } = await supabase
        .from("tenants")
        .insert([
          {
            user_id: uid,
            business_name: cleanName,
            slug: uniqueSlug,
            phone: phoneInput.trim() || null,
            allow_station_choice: true,
            subscription_plan: "trial",
            subscription_status: "active",
          },
        ])
        .select()
        .single();

      if (!insertErr) {
        createdTenant = data;
        break;
      }

      if (insertErr.code !== "23505") {
        throw new Error("No se pudo crear el comercio. Intentá con otro nombre.");
      }
    }

    if (!createdTenant) {
      throw new Error("No se pudo crear el comercio. Intentá con otro nombre.");
    }

    const tenantId = createdTenant.id;

    const { data: createdStation, error: stationErr } = await supabase
      .from("stations")
      .insert([
        {
          tenant_id: tenantId,
          name: "Puesto 1 • Principal",
          is_active: true,
        },
      ])
      .select()
      .single();

    if (stationErr) {
      throw new Error("El comercio se creó, pero falló la estación inicial.");
    }

    const defaultSchedules = [1, 2, 3, 4, 5, 6].map((dayOfWeek) => ({
      tenant_id: tenantId,
      station_id: createdStation.id,
      day_of_week: dayOfWeek,
      start_time: "09:00:00",
      end_time: "19:00:00",
    }));

    await Promise.all([
      supabase.from("services").insert([
        {
          tenant_id: tenantId,
          name: "Corte de pelo",
          duration_minutes: 30,
          price: 10000,
          is_active: true,
        },
        {
          tenant_id: tenantId,
          name: "Corte + Barba",
          duration_minutes: 45,
          price: 13500,
          is_active: true,
        },
      ]),
      supabase.from("schedules").insert(defaultSchedules),
    ]);

    navigate("/admin?welcome=1", { replace: true });
  }

  async function handleAuthSubmit(e) {
    e.preventDefault();
    setSubmitting(true);
    setErrorMsg(null);
    setInfoMsg(null);

    try {
      if (mode === "login") {
        const { data, error } = await supabase.auth.signInWithPassword({
          email: email.trim(),
          password,
        });
        if (error) throw new Error("Email o contraseña incorrectos.");
        await checkUserAndTenant(data.user);
      } else {
        if (!businessName.trim()) {
          throw new Error("Ingresá el nombre de tu comercio.");
        }

        const { data, error } = await supabase.auth.signUp({
          email: email.trim(),
          password,
        });
        if (error) throw new Error(error.message);

        if (data.session && data.user) {
          await bootstrapTenantForUser(data.user.id, businessName, phone);
        } else {
          setInfoMsg(
            "Revisá tu correo para confirmar la cuenta. Al iniciar sesión completaremos tu comercio."
          );
          setMode("login");
        }
      }
    } catch (err) {
      setErrorMsg(err.message);
    } finally {
      setSubmitting(false);
    }
  }

  async function handleOnboardingSubmit(e) {
    e.preventDefault();
    if (!userId || !businessName.trim()) return;

    setSubmitting(true);
    setErrorMsg(null);

    try {
      await bootstrapTenantForUser(userId, businessName, phone);
    } catch (err) {
      setErrorMsg(err.message);
    } finally {
      setSubmitting(false);
    }
  }

  if (checkingSession) {
    return (
      <div
        className="min-h-screen bg-bg text-muted flex flex-col items-center justify-center gap-3 text-sm"
        role="status"
        aria-label="Verificando sesión"
      >
        <Spinner className="h-6 w-6 text-accent" />
        Verificando sesión...
      </div>
    );
  }

  return (
    <div className="safe-top safe-bottom flex min-h-screen items-center justify-center bg-bg px-4 py-10 text-fg">
      <div className="w-full max-w-md space-y-6 rounded-2xl border border-line bg-surface p-6 shadow-panel">
        <div className="space-y-1">
          <p className="font-display text-2xl font-bold tracking-tight text-accent sm:text-3xl">
            {APP_NAME}
          </p>
          <p className="text-xs font-medium text-muted">{APP_TAGLINE}</p>
          <h1 className="pt-3 text-xl font-semibold text-fg">
            {mode === "onboarding"
              ? "Configurá tu negocio"
              : mode === "login"
                ? "Iniciar sesión"
                : "Crear cuenta y comercio"}
          </h1>
          <p className="text-xs text-muted">
            {mode === "onboarding"
              ? "Último paso: crearemos tu agenda y enlace público automáticamente."
              : "Gestioná tus turnos, estaciones y recordatorios por WhatsApp."}
          </p>
        </div>

        {mode !== "onboarding" ? (
          <>
            <div className="grid grid-cols-2 rounded-xl border border-line bg-bg p-1 text-xs font-medium">
              <button
                type="button"
                onClick={() => {
                  setMode("login");
                  setErrorMsg(null);
                }}
                className={`min-h-11 rounded-lg py-2.5 transition ${
                  mode === "login"
                    ? "bg-accent text-accent-fg font-semibold"
                    : "text-muted hover:text-fg"
                }`}
              >
                Ingresar
              </button>
              <button
                type="button"
                onClick={() => {
                  setMode("register");
                  setErrorMsg(null);
                }}
                className={`min-h-11 rounded-lg py-2.5 transition ${
                  mode === "register"
                    ? "bg-accent text-accent-fg font-semibold"
                    : "text-muted hover:text-fg"
                }`}
              >
                Registrarse
              </button>
            </div>

            <form onSubmit={handleAuthSubmit} className="space-y-3.5">
              {mode === "register" && (
                <>
                  <div>
                    <label htmlFor="register-business-name" className="mb-1 block text-xs text-muted">
                      Nombre del comercio
                    </label>
                    <div className="relative">
                      <Store className="h-4 w-4 text-muted absolute left-3.5 top-3" />
                      <input
                        id="register-business-name"
                        type="text"
                        required
                        placeholder="Ej. Barbería El Galpón"
                        value={businessName}
                        onChange={(e) => setBusinessName(e.target.value)}
                        className={INPUT_ICON_CLASS}
                      />
                    </div>
                  </div>

                  <div>
                    <label htmlFor="register-phone" className="mb-1 block text-xs text-muted">
                      WhatsApp del negocio (opcional)
                    </label>
                    <input
                      id="register-phone"
                      type="tel"
                      placeholder="Ej. 2615551234"
                      value={phone}
                      onChange={(e) => setPhone(e.target.value)}
                      className={INPUT_CLASS}
                    />
                  </div>
                </>
              )}

              <div>
                <label htmlFor="auth-email" className="mb-1 block text-xs text-muted">
                  Email
                </label>
                <div className="relative">
                  <Mail className="h-4 w-4 text-muted absolute left-3.5 top-3" />
                  <input
                    id="auth-email"
                    type="email"
                    required
                    placeholder="dueño@comercio.com"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    className={INPUT_ICON_CLASS}
                  />
                </div>
              </div>

              <div>
                <label htmlFor="auth-password" className="mb-1 block text-xs text-muted">
                  Contraseña
                </label>
                <div className="relative">
                  <Lock className="h-4 w-4 text-muted absolute left-3.5 top-3" />
                  <input
                    id="auth-password"
                    type="password"
                    required
                    minLength={6}
                    placeholder="Mínimo 6 caracteres"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    className={INPUT_ICON_CLASS}
                  />
                </div>
              </div>

              {infoMsg && (
                <p className="rounded-xl border border-line bg-ok-soft p-3 text-xs text-ok">
                  {infoMsg}
                </p>
              )}

              {errorMsg && (
                <p className="rounded-xl border border-line bg-bad-soft p-3 text-xs text-bad">
                  {errorMsg}
                </p>
              )}

              <button type="submit" disabled={submitting} className={PRIMARY_BTN}>
                {submitting
                  ? "Procesando..."
                  : mode === "login"
                    ? "Entrar al panel"
                    : "Crear mi cuenta"}
                <ArrowRight className="h-4 w-4" />
              </button>
            </form>
          </>
        ) : (
          <form onSubmit={handleOnboardingSubmit} className="space-y-3.5">
            <div>
              <label htmlFor="onboarding-business-name" className="mb-1 block text-xs text-muted">
                Nombre del comercio
              </label>
              <input
                id="onboarding-business-name"
                type="text"
                required
                placeholder="Ej. Barbería El Galpón"
                value={businessName}
                onChange={(e) => setBusinessName(e.target.value)}
                className={INPUT_CLASS}
              />
            </div>

            <div>
              <label htmlFor="onboarding-phone" className="mb-1 block text-xs text-muted">
                WhatsApp del negocio
              </label>
              <input
                id="onboarding-phone"
                type="tel"
                placeholder="Ej. 2615551234"
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                className={INPUT_CLASS}
              />
            </div>

            {errorMsg && (
              <p className="rounded-xl border border-line bg-bad-soft p-3 text-xs text-bad">
                {errorMsg}
              </p>
            )}

            <button type="submit" disabled={submitting} className={PRIMARY_BTN}>
              {submitting ? "Creando comercio..." : "Finalizar y abrir agenda"}
              <ArrowRight className="h-4 w-4" />
            </button>
          </form>
        )}
      </div>
      <PoweredByNiva variant="fixed" />
    </div>
  );
}