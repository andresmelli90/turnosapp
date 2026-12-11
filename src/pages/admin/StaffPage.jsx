import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { ArrowLeft, Trash2, UserPlus, Users } from "lucide-react";
import { supabase } from "../../lib/supabase";
import { Spinner } from "../../components/ui/Skeleton";
import { Button } from "../../components/ui/Button";
import { Input } from "../../components/ui/Input";
/**
 * Gestión simple de staff: el dueño invita por user_id (UUID de auth.users).
 * El colaborador se registra en /login y comparte su user id; el dueño lo agrega acá.
 */
export function StaffPage() {
  const [loading, setLoading] = useState(true);
  const [tenant, setTenant] = useState(null);
  const [members, setMembers] = useState([]);
  const [userId, setUserId] = useState("");
  const [error, setError] = useState(null);
  const [info, setInfo] = useState(null);
  const [saving, setSaving] = useState(false);
  const [myId, setMyId] = useState("");

  async function load() {
    setLoading(true);
    setError(null);
    try {
      const {
        data: { user },
      } = await supabase.auth.getUser();
      if (!user) throw new Error("Sesión no iniciada.");
      setMyId(user.id);

      const { data: tenantData, error: tErr } = await supabase
        .from("tenants")
        .select("id, business_name, user_id")
        .eq("user_id", user.id)
        .single();
      if (tErr || !tenantData) throw new Error("Solo el dueño del comercio puede gestionar el equipo.");

      setTenant(tenantData);
      const { data: rows, error: mErr } = await supabase
        .from("tenant_members")
        .select("id, user_id, role, created_at")
        .eq("tenant_id", tenantData.id)
        .order("created_at");
      if (mErr) throw new Error("No se pudo cargar el equipo. ¿Aplicaste la migración 20261202?");
      setMembers(rows ?? []);
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    load();
  }, []);

  async function handleAdd(e) {
    e.preventDefault();
    if (!tenant || !userId.trim()) return;
    setSaving(true);
    setError(null);
    setInfo(null);
    const { error: insErr } = await supabase.from("tenant_members").insert([
      {
        tenant_id: tenant.id,
        user_id: userId.trim(),
        role: "staff",
      },
    ]);
    setSaving(false);
    if (insErr) {
      setError(
        insErr.code === "23505"
          ? "Esa persona ya está en el equipo."
          : "No se pudo agregar. Verificá que el UUID sea de un usuario registrado."
      );
      return;
    }
    setUserId("");
    setInfo("Miembro agregado. Ya puede entrar a /admin con su cuenta.");
    load();
  }

  async function handleRemove(id) {
    const { error: delErr } = await supabase.from("tenant_members").delete().eq("id", id);
    if (delErr) {
      setError("No se pudo quitar al miembro.");
      return;
    }
    setMembers((prev) => prev.filter((m) => m.id !== id));
  }

  if (loading) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-bg text-muted">
        <Spinner className="h-5 w-5" />
      </div>
    );
  }

  return (
    <div className="safe-bottom min-h-screen bg-bg text-fg">
      <header className="safe-top sticky top-0 z-20 border-b border-white/10 bg-ink text-cream shadow-panel">
        <div className="mx-auto flex max-w-2xl items-center gap-3 px-4 py-3.5">
          <Link
            to="/admin"
            className="inline-flex h-10 w-10 items-center justify-center rounded-xl border border-cream/15 bg-white/5 text-cream/80 transition hover:bg-white/10 hover:text-cream"
            aria-label="Volver"
          >
            <ArrowLeft className="h-4 w-4" />
          </Link>
          <div>
            <h1 className="text-base font-semibold text-cream">Equipo</h1>
            <p className="text-xs text-cream/65">Colaboradores con acceso al panel</p>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-2xl space-y-5 px-4 py-6">
        {error && (
          <p role="alert" className="rounded-xl border border-bad/40 bg-bad-soft p-3 text-sm">
            {error}
          </p>
        )}
        {info && (
          <p className="rounded-xl border border-ok/30 bg-ok-soft p-3 text-sm text-ok">{info}</p>
        )}

        <section className="rounded-2xl border border-line bg-surface p-5 space-y-3">
          <div className="flex items-center gap-2">
            <Users className="h-4 w-4 text-accent-text" aria-hidden />
            <h2 className="text-sm font-semibold">Cómo invitar</h2>
          </div>
          <ol className="list-decimal space-y-1 pl-5 text-xs text-muted">
            <li>La persona se registra en /login (puede omitir crear comercio si ya va a ser staff).</li>
            <li>Te pasa su User ID de Supabase Auth.</li>
            <li>Lo agregás acá. Luego entra a /admin con su email y contraseña.</li>
          </ol>
          {myId && (
            <p className="rounded-xl bg-bg px-3 py-2 text-[11px] text-muted">
              Tu user id (dueño): <code className="text-fg">{myId}</code>
            </p>
          )}
        </section>

        <form onSubmit={handleAdd} className="space-y-3 rounded-2xl border border-line bg-surface p-5">
          <Input
            id="staff-user-id"
            label="User ID del colaborador"
            placeholder="uuid de auth.users"
            value={userId}
            onChange={(e) => setUserId(e.target.value)}
            required
          />
          <Button type="submit" disabled={saving} className="w-full">
            <UserPlus className="h-4 w-4" aria-hidden />
            {saving ? "Agregando…" : "Agregar al equipo"}
          </Button>
        </form>

        <ul className="space-y-2">
          {members.length === 0 && (
            <li className="rounded-2xl border border-dashed border-line p-6 text-center text-sm text-muted">
              Todavía no hay colaboradores.
            </li>
          )}
          {members.map((m) => (
            <li
              key={m.id}
              className="flex items-center justify-between gap-3 rounded-2xl border border-line bg-surface px-4 py-3"
            >
              <div className="min-w-0">
                <p className="truncate text-sm font-semibold">{m.user_id}</p>
                <p className="text-[11px] uppercase tracking-wide text-muted">{m.role}</p>
              </div>
              <button
                type="button"
                onClick={() => handleRemove(m.id)}
                aria-label="Quitar del equipo"
                className="rounded-xl border border-line p-2 text-muted hover:border-bad/40 hover:bg-bad-soft hover:text-bad"
              >
                <Trash2 className="h-4 w-4" />
              </button>
            </li>
          ))}
        </ul>
      </main>
    </div>
  );
}
