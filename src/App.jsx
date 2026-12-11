import { lazy, Suspense } from "react";
import { BrowserRouter, Routes, Route, Navigate, useLocation } from "react-router-dom";
import { ToastProvider } from "./components/ui/Toast";
import { ErrorBoundary } from "./components/ui/ErrorBoundary";
import { ProtectedRoute } from "./components/ui/ProtectedRoute";
import { AdminLayout } from "./components/admin/AdminLayout";
import { BookingSkeleton, DashboardSkeleton } from "./components/ui/Skeleton";

const LandingPage = lazy(() =>
  import("./pages/LandingPage").then((m) => ({ default: m.LandingPage }))
);
const PublicBookingPage = lazy(() =>
  import("./pages/public/PublicBookingPage").then((m) => ({ default: m.PublicBookingPage }))
);
const ManageBookingPage = lazy(() =>
  import("./pages/public/ManageBookingPage").then((m) => ({ default: m.ManageBookingPage }))
);
const PaymentResultPage = lazy(() =>
  import("./pages/public/PaymentResultPage").then((m) => ({ default: m.PaymentResultPage }))
);
const AliasDepositPage = lazy(() =>
  import("./pages/public/AliasDepositPage").then((m) => ({ default: m.AliasDepositPage }))
);
const BusinessDirectoryPage = lazy(() =>
  import("./pages/public/BusinessDirectoryPage").then((m) => ({
    default: m.BusinessDirectoryPage,
  }))
);
const LoginPage = lazy(() =>
  import("./pages/admin/LoginPage").then((m) => ({ default: m.LoginPage }))
);
const DashboardPage = lazy(() =>
  import("./pages/admin/DashboardPage").then((m) => ({ default: m.DashboardPage }))
);
const SettingsPage = lazy(() =>
  import("./pages/admin/SettingsPage").then((m) => ({ default: m.SettingsPage }))
);
const AnalyticsPage = lazy(() =>
  import("./pages/admin/AnalyticsPage").then((m) => ({ default: m.AnalyticsPage }))
);
const StaffPage = lazy(() =>
  import("./pages/admin/StaffPage").then((m) => ({ default: m.StaffPage }))
);

function RouteFallback() {
  const { pathname } = useLocation();
  if (pathname.startsWith("/admin")) {
    return (
      <div className="min-h-screen bg-bg">
        <DashboardSkeleton />
      </div>
    );
  }
  if (pathname === "/pago" || pathname === "/confirmacion") {
    return (
      <div
        style={{
          minHeight: "100dvh",
          background: "#f4f8f9",
          color: "#5a6f78",
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          fontFamily: '"DM Sans", system-ui, sans-serif',
        }}
      >
        Cargando…
      </div>
    );
  }
  if (
    pathname === "/" ||
    pathname === "/login" ||
    pathname === "/gestionar" ||
    pathname.startsWith("/gestionar/") ||
    pathname.startsWith("/cancel/") ||
    pathname === "/negocios"
  ) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-bg text-muted">
        Cargando…
      </div>
    );
  }
  return (
    <div className="min-h-screen bg-bg">
      <BookingSkeleton />
    </div>
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <ToastProvider>
        <BrowserRouter>
          <Suspense fallback={<RouteFallback />}>
            <Routes>
              <Route path="/" element={<LandingPage />} />
              <Route path="/login" element={<LoginPage />} />
              <Route path="/gestionar" element={<ManageBookingPage />} />
              <Route path="/gestionar/:code" element={<ManageBookingPage />} />
              <Route path="/cancel/:token" element={<ManageBookingPage />} />
              <Route path="/pago" element={<PaymentResultPage />} />
              <Route path="/confirmacion" element={<AliasDepositPage />} />
              <Route path="/negocios" element={<BusinessDirectoryPage />} />
              <Route element={<ProtectedRoute />}>
                <Route element={<AdminLayout />}>
                  <Route path="/admin" element={<DashboardPage />} />
                  <Route path="/admin/settings" element={<SettingsPage />} />
                  <Route path="/admin/analytics" element={<AnalyticsPage />} />
                  <Route path="/admin/staff" element={<StaffPage />} />
                </Route>
              </Route>
              <Route path="/:slug" element={<PublicBookingPage />} />
              <Route path="*" element={<Navigate to="/" replace />} />
            </Routes>
          </Suspense>
        </BrowserRouter>
      </ToastProvider>
    </ErrorBoundary>
  );
}
