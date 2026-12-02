import { useEffect, useState } from "react";
import { Navigate, Outlet, useLocation } from "react-router-dom";
import { supabase } from "../../lib/supabase";
import { Spinner } from "./Skeleton";

/** Protege /admin/*: antes cada página resolvía la sesión por su cuenta (y /admin mostraba un error en vez de redirigir). */
export function ProtectedRoute() {
  const [state, setState] = useState("checking"); // checking | in | out
  const location = useLocation();

  useEffect(() => {
    let active = true;
    supabase.auth.getSession().then(({ data }) => active && setState(data.session ? "in" : "out"));
    const { data: sub } = supabase.auth.onAuthStateChange((_e, session) => active && setState(session ? "in" : "out"));
    return () => { active = false; sub.subscription.unsubscribe(); };
  }, []);

  if (state === "checking") {
    return <div className="flex min-h-screen items-center justify-center bg-bg text-muted"><Spinner className="h-5 w-5" /></div>;
  }
  if (state === "out") return <Navigate to="/login" replace state={{ from: location.pathname }} />;
  return <Outlet />;
}
