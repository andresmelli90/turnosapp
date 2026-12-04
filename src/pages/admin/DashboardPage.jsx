import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import {
  ArrowUpRight,
  Banknote,
  BarChart3,
  Bell,
  BellOff,
  CalendarDays,
  CalendarRange,
  Check,
  Columns3,
  Copy,
  Clock3,
  ExternalLink,
  LogOut,
  Menu,
  Moon,
  Plus,
  Settings,
  Sparkles,
  Sun,
  X,
} from "lucide-react";
import { supabase } from "../../lib/supabase";
import { useAdminDashboard } from "../../hooks/useAdminDashboard";
import { useAdminTheme } from "../../components/admin/adminThemeContext";
import { useNow } from "../../hooks/useNow";
import { updateStationName } from "../../lib/stations";
import {
  DEFAULT_TIMEZONE,
  formatDisplayDate,
  formatLongDate,
  getMonthGrid,
  getWeekDays,
  nowInTimezone,
  shiftISODate,
  shiftMonth,
  timeToMinutes,
} from "../../lib/dates";
import { whatsappUrl } from "../../lib/format";
import { loadNotifyPrefs, saveNotifyPrefs } from "../../lib/notifyPrefs";
import {
  appendNotifyHistory,
  clearNotifyHistory,
  loadNotifyHistory,
  loadNotifyPanelOpen,
  markAllNotifyHistoryRead,
  saveNotifyPanelOpen,
  unreadNotifyCount,
} from "../../lib/notifyHistory";
import {
  getDefaultCalendarPrefs,
  loadCalendarPrefs,
  resetCalendarPrefs,
  saveCalendarPrefs,
} from "../../lib/calendarPrefs";
import { playNotifyChime } from "../../lib/notifySound";
import { useToast } from "../../components/ui/Toast";
import { ConfirmDialog } from "../../components/ui/ConfirmDialog";
import { DashboardSkeleton } from "../../components/ui/Skeleton";
import { StatsCards } from "../../components/admin/StatsCards";
import { DayToolbar } from "../../components/admin/DayToolbar";
import { StationColumn } from "../../components/admin/StationColumn";
import { ManualBookingModal } from "../../components/admin/ManualBookingModal";
import { OnboardingChecklist } from "../../components/admin/OnboardingChecklist";
import { PendingTransfersMenu } from "../../components/admin/PendingTransfersMenu";
import { NotificationHistoryPanel } from "../../components/admin/NotificationHistoryPanel";
import { getDepositBadge } from "../../components/admin/depositBadge";
import { WeekCalendarView, shiftWeekFromDate } from "../../components/admin/WeekCalendarView";
import { MonthCalendarView } from "../../components/admin/MonthCalendarView";
import { DayCalendarView } from "../../components/admin/DayCalendarView";
import { AppointmentDetailModal } from "../../components/admin/AppointmentDetailModal";
import { CalendarSettingsModal } from "../../components/admin/CalendarSettingsModal";
import { RescheduleModal } from "../../components/admin/RescheduleModal";

const headerBtn =
  "inline-flex min-h-10 items-center justify-center gap-2 rounded-xl border border-line/80 bg-surface/80 px-3 py-2 text-xs font-semibold text-fg shadow-sm transition-all duration-200 hover:-translate-y-0.5 hover:border-accent/50 hover:bg-surface hover:shadow-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/60";

const VIEW_KEY = "turnero_admin_view";
const VIEWS = [
  { id: "stations", label: "Puestos", icon: Columns3 },
  { id: "day", label: "Día", icon: Clock3 },
  { id: "week", label: "Semana", icon: CalendarRange },
  { id: "month", label: "Mes", icon: CalendarDays },
];

function loadViewMode() {
  try {
    const v = localStorage.getItem(VIEW_KEY);
    if (v === "week" || v === "month" || v === "stations" || v === "day") return v;
  } catch {
    /* noop */
  }
  return "day";
}

export function DashboardPage() {
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const toast = useToast();
  const { theme, toggle } = useAdminTheme();
  const now = useNow(60_000);
  const [showWelcome] = useState(() => searchParams.get("welcome") === "1");

  const [selectedDate, setSelectedDate] = useState(() => nowInTimezone(DEFAULT_TIMEZONE).dateStr);
  const [dateReady, setDateReady] = useState(false);
  const [viewMode, setViewMode] = useState(loadViewMode);
  const [filter, setFilter] = useState("all");
  const [pendingTransfersOpen, setPendingTransfersOpen] = useState(false);
  const [calendarPrefs, setCalendarPrefs] = useState(() => loadCalendarPrefs());
  const [calendarSettingsOpen, setCalendarSettingsOpen] = useState(false);
  const [copied, setCopied] = useState(false);
  const [modal, setModal] = useState({
    open: false,
    stationId: "",
    date: null,
    time: "10:00",
  });
  const [detailApp, setDetailApp] = useState(null);
  const [rescheduleApp, setRescheduleApp] = useState(null);
  const [markingPaidId, setMarkingPaidId] = useState(null);
  const [emailSendingId, setEmailSendingId] = useState(null);
  const [confirm, setConfirm] = useState(null);
  const cancelReasonRef = useRef(null);
  const [confirming, setConfirming] = useState(false);
  const [sendingEmails, setSendingEmails] = useState(false);
  const [notifyPrefs, setNotifyPrefs] = useState(() => {
    const prefs = loadNotifyPrefs();
    if (
      typeof Notification !== "undefined" &&
      Notification.permission === "granted" &&
      prefs.browser
    ) {
      return prefs;
    }
    // Si el permiso del SO no está granted, no marcar browser como activo
    if (typeof Notification !== "undefined" && Notification.permission !== "granted") {
      return { ...prefs, browser: false };
    }
    return prefs;
  });
  const [notifyMenuOpen, setNotifyMenuOpen] = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [notifyHistory, setNotifyHistory] = useState([]);
  const [notifyPanelOpen, setNotifyPanelOpen] = useState(() => loadNotifyPanelOpen());
  const notifyMenuRef = useRef(null);
  const mobileMenuRef = useRef(null);

  const servicesRef = useRef([]);
  const appointmentsRef = useRef([]);
  const tenantIdRef = useRef(null);
  const selectedDateRef = useRef(selectedDate);
  const toastRef = useRef(toast);
  const notifyPrefsRef = useRef(notifyPrefs);
  useEffect(() => {
    selectedDateRef.current = selectedDate;
  }, [selectedDate]);
  useEffect(() => {
    toastRef.current = toast;
  }, [toast]);
  useEffect(() => {
    notifyPrefsRef.current = notifyPrefs;
  }, [notifyPrefs]);

  useEffect(() => {
    if (!notifyMenuOpen && !mobileMenuOpen) return;
    const onDoc = (e) => {
      if (notifyMenuOpen && !notifyMenuRef.current?.contains(e.target)) {
        setNotifyMenuOpen(false);
      }
      if (mobileMenuOpen && !mobileMenuRef.current?.contains(e.target)) {
        setMobileMenuOpen(false);
      }
    };
    const onKey = (e) => {
      if (e.key !== "Escape") return;
      setNotifyMenuOpen(false);
      setMobileMenuOpen(false);
    };
    document.addEventListener("mousedown", onDoc);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDoc);
      document.removeEventListener("keydown", onKey);
    };
  }, [notifyMenuOpen, mobileMenuOpen]);

  const updateNotifyPrefs = useCallback((patch) => {
    setNotifyPrefs((prev) => saveNotifyPrefs({ ...prev, ...patch }));
  }, []);

  const setNotifyPanel = useCallback((openOrUpdater) => {
    setNotifyPanelOpen((prev) => {
      const next =
        typeof openOrUpdater === "function" ? openOrUpdater(prev) : Boolean(openOrUpdater);
      return saveNotifyPanelOpen(next);
    });
  }, []);

  const handleRealtimeAppointment = useCallback(({ type, appointment: row }) => {
    if (!row) return;
    const prefs = notifyPrefsRef.current;

    const time = String(row.start_time || "").slice(0, 5);
    const serviceName =
      servicesRef.current.find((s) => s.id === row.service_id)?.name || "turno";
    const dayLabel =
      row.date === selectedDateRef.current ? null : formatDisplayDate(row.date);
    const who = row.client_name || "Cliente";

    let message;
    let browserTitle = "Nuevo turno";
    let historyType = type || "created";
    if (type === "paid") {
      message = dayLabel
        ? `Seña pagada: ${who} · ${dayLabel} ${time} hs`
        : `Seña pagada: ${who} · ${time} hs · ${serviceName}`;
      browserTitle = "Seña acreditada";
    } else if (type === "transfer_claimed") {
      message = dayLabel
        ? `Cliente dice que transfirió la seña: ${who} · ${dayLabel} ${time} hs`
        : `Cliente dice que transfirió la seña: ${who} · ${time} hs · ${serviceName}`;
      browserTitle = "Transferencia informada";
    } else if (type === "cancelled") {
      message = dayLabel
        ? `Cliente canceló: ${who} · ${dayLabel} ${time} hs`
        : `Cliente canceló: ${who} · ${time} hs · ${serviceName}`;
      browserTitle = "Turno cancelado";
      historyType = "cancelled";
    } else if (type === "rescheduled") {
      message = dayLabel
        ? `Cliente reprogramó: ${who} · ${dayLabel} ${time} hs`
        : `Cliente reprogramó: ${who} · ${time} hs · ${serviceName}`;
      browserTitle = "Turno reprogramado";
      historyType = "rescheduled";
    } else if (row.status === "pending_payment") {
      message = dayLabel
        ? `Nueva reserva (pendiente de seña): ${who} · ${dayLabel} ${time} hs`
        : `Nueva reserva (pendiente de seña): ${who} · ${time} hs · ${serviceName}`;
      browserTitle = "Reserva pendiente";
      historyType = "pending_payment";
    } else {
      message = dayLabel
        ? `Nuevo turno: ${who} · ${dayLabel} ${time} hs`
        : `Nuevo turno: ${who} · ${time} hs · ${serviceName}`;
      historyType = "created";
    }

    const tenantId = tenantIdRef.current;
    if (tenantId) {
      setNotifyHistory(
        appendNotifyHistory(tenantId, {
          id: `${row.id}-${historyType}-${Date.now()}`,
          type: historyType,
          appointmentId: row.id,
          title: browserTitle,
          message,
        })
      );
    }

    if (!prefs.toasts && !prefs.sound && !prefs.browser) return;

    if (prefs.toasts) toastRef.current.info(message, 7000);
    if (prefs.sound) {
      playNotifyChime(
        type === "paid" || type === "transfer_claimed" ? "paid" : "created"
      );
    }

    if (
      prefs.browser &&
      typeof Notification !== "undefined" &&
      Notification.permission === "granted" &&
      document.visibilityState === "hidden"
    ) {
      try {
        new Notification(browserTitle, {
          body: message,
          tag: `appt-${row.id}-${type}`,
        });
      } catch {
        /* Notification puede fallar en algunos contextos */
      }
    }
  }, []);

  const dateRange = useMemo(() => {
    if (viewMode === "week") {
      const days = getWeekDays(selectedDate);
      return { from: days[0].iso, to: days[6].iso };
    }
    if (viewMode === "month") {
      const grid = getMonthGrid(selectedDate);
      return {
        from: grid.days[0]?.iso || selectedDate,
        to: grid.days[grid.days.length - 1]?.iso || selectedDate,
      };
    }
    // stations + day: un solo día
    return { from: selectedDate, to: selectedDate };
  }, [viewMode, selectedDate]);

  const {
    loading,
    loadingAppointments,
    error,
    tenant,
    stations,
    services,
    schedules,
    schedulesCount,
    scheduleBlocks,
    appointments,
    pendingTransferConfirmations,
    clientFields,
    setStations,
    cancelAppointment,
    cancelDayAppointments,
    markReminderSent,
    markEmailReminderSent,
    markDepositPaid,
    markRefundDone,
    createManualAppointment,
    rescheduleAppointment,
    retry,
  } = useAdminDashboard(selectedDate, {
    onRealtimeAppointment: handleRealtimeAppointment,
    dateFrom: dateRange.from,
    dateTo: dateRange.to,
  });

  useEffect(() => {
    servicesRef.current = services;
  }, [services]);

  useEffect(() => {
    appointmentsRef.current = appointments;
  }, [appointments]);

  useEffect(() => {
    tenantIdRef.current = tenant?.id || null;
    if (!tenant?.id) {
      setNotifyHistory([]);
      return;
    }
    const loaded = loadNotifyHistory(tenant.id);
    if (notifyPanelOpen) {
      setNotifyHistory(markAllNotifyHistoryRead(tenant.id));
    } else {
      setNotifyHistory(loaded);
    }
    // Solo al cambiar de tenant; el panel se marca leído al abrir.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tenant?.id]);

  // Mantener el detalle sincronizado (o cerrarlo si el turno ya no está).
  useEffect(() => {
    if (!detailApp?.id) return;
    const fresh = appointments.find((a) => a.id === detailApp.id);
    if (!fresh) setDetailApp(null);
    else if (fresh !== detailApp) setDetailApp(fresh);
  }, [appointments, detailApp]);

  const notifyUnread = useMemo(() => unreadNotifyCount(notifyHistory), [notifyHistory]);

  const closeNotifyPanel = useCallback(() => {
    setNotifyPanel(false);
  }, [setNotifyPanel]);

  const toggleNotifyPanel = useCallback(() => {
    setNotifyPanelOpen((prev) => {
      const next = !prev;
      saveNotifyPanelOpen(next);
      if (next) {
        setPendingTransfersOpen(false);
        setNotifyMenuOpen(false);
        setMobileMenuOpen(false);
        const tenantId = tenantIdRef.current;
        if (tenantId) setNotifyHistory(markAllNotifyHistoryRead(tenantId));
      }
      return next;
    });
  }, []);

  useEffect(() => {
    if (!notifyPanelOpen) return;
    const onKey = (e) => {
      if (e.key === "Escape") closeNotifyPanel();
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [notifyPanelOpen, closeNotifyPanel]);

  const handleSelectNotifyItem = useCallback((item) => {
    const app =
      (item?.appointmentId &&
        appointmentsRef.current.find((a) => a.id === item.appointmentId)) ||
      null;
    if (app) {
      if (app.date) setSelectedDate(app.date);
      setDetailApp(app);
    } else {
      toastRef.current.info(
        "Ese turno no está en la agenda cargada. Cambiá de día o actualizá."
      );
    }
    setNotifyPanel(false);
  }, [setNotifyPanel]);

  const handleMarkAllNotifyRead = useCallback(() => {
    const tenantId = tenantIdRef.current;
    if (!tenantId) return;
    setNotifyHistory(markAllNotifyHistoryRead(tenantId));
  }, []);

  const handleClearNotifyHistory = useCallback(() => {
    const tenantId = tenantIdRef.current;
    if (!tenantId) return;
    setNotifyHistory(clearNotifyHistory(tenantId));
  }, []);

  function changeViewMode(id) {
    setViewMode(id);
    try {
      localStorage.setItem(VIEW_KEY, id);
    } catch {
      /* noop */
    }
  }

  async function toggleBrowserNotify(next) {
    if (!next) {
      updateNotifyPrefs({ browser: false });
      return;
    }
    if (typeof Notification === "undefined") {
      toast.info("Este navegador no soporta notificaciones de escritorio.");
      updateNotifyPrefs({ browser: false });
      return;
    }
    try {
      let perm = Notification.permission;
      if (perm === "default") perm = await Notification.requestPermission();
      if (perm === "granted") {
        updateNotifyPrefs({ browser: true });
        toast.success("Avisos del navegador activados.");
      } else {
        updateNotifyPrefs({ browser: false });
        toast.info("El navegador bloqueó las notificaciones.");
      }
    } catch {
      updateNotifyPrefs({ browser: false });
      toast.error("No se pudieron activar las notificaciones.");
    }
  }

  useEffect(() => {
    if (!showWelcome || !searchParams.has("welcome")) return;
    const next = new URLSearchParams(searchParams);
    next.delete("welcome");
    setSearchParams(next, { replace: true });
  }, [showWelcome, searchParams, setSearchParams]);

  const tz = tenant?.timezone || DEFAULT_TIMEZONE;
  const clock = nowInTimezone(tz, now);
  const todayIso = clock.dateStr;
  const tomorrowIso = shiftISODate(todayIso, 1);
  const isToday = selectedDate === todayIso;
  const isTomorrow = selectedDate === tomorrowIso;

  // Alinear "hoy" con la timezone del comercio apenas carga
  useEffect(() => {
    if (!tenant?.timezone || dateReady) return;
    setSelectedDate(nowInTimezone(tenant.timezone).dateStr);
    setDateReady(true);
  }, [tenant?.timezone, dateReady]);

  /** Turnos del día seleccionado (stats / vista puestos). */
  const dayAppointments = useMemo(
    () => appointments.filter((a) => a.date === selectedDate),
    [appointments, selectedDate]
  );

  const stats = useMemo(() => {
    const s = {
      total: dayAppointments.length,
      paidCount: 0,
      pendingCount: 0,
      transferReportedCount: 0,
      refundCount: 0,
      noneCount: 0,
      paidTotal: 0,
      upcoming: 0,
    };

    for (const a of dayAppointments) {
      const key = getDepositBadge(a).key;

      if (key === "paid") {
        s.paidCount++;
        s.paidTotal += Number(a.deposit_amount ?? 0);
      } else if (key === "refund") {
        s.refundCount++;
      } else if (key === "transfer_reported") {
        s.transferReportedCount++;
        s.pendingCount++;
      } else if (key === "pending") {
        s.pendingCount++;
      } else {
        s.noneCount++;
      }

      if (isToday && timeToMinutes(a.end_time) > clock.minutes) {
        s.upcoming++;
      }
    }

    return s;
  }, [dayAppointments, isToday, clock.minutes]);

  const filters = [
    { id: "all", label: "Todos", count: stats.total },
    { id: "paid", label: "Seña paga", count: stats.paidCount },
    {
      id: "transfer_reported",
      label: "Por confirmar",
      count: stats.transferReportedCount,
    },
    { id: "pending", label: "Pendiente", count: stats.pendingCount },
    { id: "refund", label: "Devolver", count: stats.refundCount },
    { id: "none", label: "Sin seña", count: stats.noneCount },
  ];

  const visible = useMemo(
    () =>
      filter === "all"
        ? dayAppointments
        : dayAppointments.filter((a) => getDepositBadge(a).key === filter),
    [dayAppointments, filter]
  );

  // Por puesto: ordenados y con estado temporal (solo hoy): pasado / en curso / próximo.
  const columns = useMemo(
    () =>
      stations.map((station) => ({
        station,
        list: visible.filter((a) => a.station_id === station.id),
      })),
    [stations, visible]
  );

  const publicUrl = tenant ? `${window.location.origin}/${tenant.slug}` : "";

  async function handleCopyLink() {
    try {
      await navigator.clipboard.writeText(publicUrl);
      setCopied(true);
      toast.success("Link copiado. ¡Compartilo por WhatsApp o Instagram!");
      setTimeout(() => setCopied(false), 2000);
    } catch {
      toast.error("No se pudo copiar el link.");
    }
  }

  async function handleLogout() {
    await supabase.auth.signOut();
    navigate("/login", { replace: true });
  }

  const handleRename = useCallback(
    async (stationId, name) => {
      try {
        const updated = await updateStationName(stationId, name);
        setStations((prev) =>
          prev.map((s) => (s.id === stationId ? { ...s, ...updated } : s))
        );
        toast.success("Puesto renombrado.");
        return true;
      } catch (err) {
        toast.error(err.message ?? "No se pudo renombrar el puesto.");
        return false;
      }
    },
    [setStations, toast]
  );

  const handleRemind = useCallback(
    async (app, stationName) => {
      const start = app.start_time.slice(0, 5);
      const day =
        app.date === tomorrowIso
          ? "mañana"
          : app.date === todayIso
            ? "hoy"
            : `el ${formatDisplayDate(app.date)}`;

      const text = `Hola ${app.client_name}, te recordamos tu turno en *${tenant.business_name}* ${day} a las *${start} hs* (${app.services?.name ?? "tu servicio"} - ${stationName}). ¡Te esperamos!`;
      const url = whatsappUrl(app.client_phone, text);

      if (!url) {
        toast.error("El teléfono de este cliente no es válido.");
        return;
      }

      window.open(url, "_blank", "noopener,noreferrer");
      await markReminderSent(app.id);
    },
    [tomorrowIso, todayIso, tenant, toast, markReminderSent]
  );

  const handleEmailRemind = useCallback(
    async (app) => {
      if (!app?.client_email) {
        toast.error("Este turno no tiene email cargado.");
        return;
      }
      const wasSent = Boolean(app.email_reminder_sent_at);
      setEmailSendingId(app.id);
      try {
        const { data, error: fnErr } = await supabase.functions.invoke(
          "send-appointment-email",
          { body: { appointmentId: app.id, type: "reminder" } }
        );
        if (fnErr) throw new Error(fnErr.message || "No se pudo contactar la función.");
        if (data?.error) throw new Error(data.error);
        if (data?.skipped === "no_email") {
          toast.error("Este turno no tiene email cargado.");
          return;
        }
        const sentAt = new Date().toISOString();
        markEmailReminderSent(app.id, sentAt);
        setDetailApp((prev) =>
          prev?.id === app.id ? { ...prev, email_reminder_sent_at: sentAt } : prev
        );
        toast.success(
          wasSent
            ? "Recordatorio reenviado por email."
            : "Recordatorio enviado por email."
        );
      } catch (err) {
        toast.error(
          err.message?.includes("Failed to send") || err.message?.includes("Functions")
            ? "No se pudo enviar. ¿Desplegaste send-appointment-email y configuraste RESEND_API_KEY?"
            : err.message || "No se pudo enviar el email."
        );
      } finally {
        setEmailSendingId(null);
      }
    },
    [toast, markEmailReminderSent]
  );

  /** Envía emails de recordatorio para los turnos de mañana (Edge Function). */
  const sendEmailReminders = useCallback(async () => {
    setSendingEmails(true);
    try {
      const { data, error: fnErr } = await supabase.functions.invoke("send-reminders", {
        body: { send: true },
      });
      if (fnErr) throw new Error(fnErr.message || "No se pudo contactar la función de emails.");
      if (data?.error) throw new Error(data.error);

      const sent = Number(data?.sent ?? 0);
      if (sent === 0) {
        toast.info(
          "No hay emails pendientes para mañana (o los clientes no cargaron email)."
        );
      } else {
        toast.success(`Se enviaron ${sent} recordatorio${sent === 1 ? "" : "s"} por email.`);
      }
      if (Array.isArray(data?.errors) && data.errors.length > 0) {
        toast.error(`${data.errors.length} envío(s) fallaron. Revisá Resend / secrets.`);
      }
    } catch (err) {
      toast.error(
        err.message?.includes("Failed to send") || err.message?.includes("Functions")
          ? "No se pudo enviar. ¿Desplegaste send-reminders y configuraste RESEND_API_KEY?"
          : err.message || "No se pudieron enviar los emails."
      );
      throw err;
    } finally {
      setSendingEmails(false);
    }
  }, [toast]);

  async function runConfirm() {
    if (!confirm) return;

    if (confirm.kind === "reschedule-wa") {
      if (confirm.url) window.open(confirm.url, "_blank", "noopener,noreferrer");
      setConfirm(null);
      return;
    }

    setConfirming(true);

    try {
      if (confirm.kind === "emails") {
        await sendEmailReminders();
      } else if (confirm.kind === "cancel-day") {
        const reason = String(cancelReasonRef.current?.value ?? "")
          .trim()
          .slice(0, 500);
        const cancelled = await cancelDayAppointments(confirm.date);
        const withEmail = cancelled.filter((a) => a.client_email);
        let mailed = 0;
        let mailFailed = 0;
        if (withEmail.length > 0) {
          const results = await Promise.allSettled(
            withEmail.map((app) =>
              supabase.functions.invoke("send-appointment-email", {
                body: {
                  appointmentId: app.id,
                  type: "cancellation",
                  reason: reason || undefined,
                },
              })
            )
          );
          for (const r of results) {
            if (r.status === "fulfilled" && !r.value.error && !r.value.data?.error) mailed++;
            else mailFailed++;
          }
        }
        const n = cancelled.length;
        toast.success(
          n === 1 ? "Se canceló 1 turno del día." : `Se cancelaron ${n} turnos del día.`
        );
        if (withEmail.length > 0) {
          if (mailFailed === 0) {
            toast.success(
              mailed === 1
                ? "Se avisó al cliente por email."
                : `Se avisó a ${mailed} clientes por email.`
            );
          } else if (mailed === 0) {
            toast.error("No se pudieron enviar los emails de cancelación.");
          } else {
            toast.error(`${mailFailed} email(s) no se pudieron enviar.`);
          }
        }
      } else if (confirm.kind === "cancel") {
        const app = confirm.app;
        const reason = String(cancelReasonRef.current?.value ?? "")
          .trim()
          .slice(0, 500);
        await cancelAppointment(app.id);
        if (app.client_email) {
          const { data: mailData, error: mailErr } = await supabase.functions.invoke(
            "send-appointment-email",
            {
              body: {
                appointmentId: app.id,
                type: "cancellation",
                reason: reason || undefined,
              },
            }
          );
          if (mailErr || mailData?.error) {
            toast.success("Turno cancelado.");
            toast.error("No se pudo enviar el email de cancelación.");
          } else if (mailData?.skipped === "no_email") {
            toast.success("Turno cancelado. El cliente no tenía email cargado.");
          } else {
            toast.success(
              reason
                ? "Turno cancelado. Se avisó al cliente por email con el motivo."
                : "Turno cancelado. Se avisó al cliente por email."
            );
          }
        } else {
          toast.success("Turno cancelado. El cliente no tenía email cargado.");
        }
      } else if (confirm.kind === "refund") {
        await markRefundDone(confirm.app.id);
        toast.success("Devolución marcada como hecha.");
      } else {
        setMarkingPaidId(confirm.app.id);
        const app = confirm.app;
        await markDepositPaid(app.id);

        let emailOk = false;
        if (app.client_email) {
          const { data: mailData, error: mailErr } = await supabase.functions.invoke(
            "send-appointment-email",
            { body: { appointmentId: app.id, type: "confirmation" } }
          );
          emailOk = !mailErr && !mailData?.error && mailData?.skipped !== "no_email";
        }

        const waText = `Hola ${app.client_name || ""}! Confirmamos que recibimos tu seña${
          Number(app.deposit_amount) > 0
            ? ` de ${Number(app.deposit_amount).toLocaleString("es-AR", {
                style: "currency",
                currency: "ARS",
                maximumFractionDigits: 0,
              })}`
            : ""
        }. Tu turno el ${app.date} a las ${String(app.start_time || "").slice(0, 5)} hs quedó confirmado. ¡Te esperamos!`;
        const wa = whatsappUrl(app.client_phone, waText);

        if (emailOk && wa) {
          toast.success("Seña confirmada. Email enviado. Abrí WhatsApp para avisar también.");
          window.open(wa, "_blank", "noopener,noreferrer");
        } else if (emailOk) {
          toast.success("Seña confirmada. Se avisó al cliente por email.");
        } else if (wa) {
          toast.success(
            app.client_email
              ? "Seña confirmada. No se pudo enviar el email; abrí WhatsApp para avisar."
              : "Seña confirmada. Abrí WhatsApp para avisar al cliente."
          );
          window.open(wa, "_blank", "noopener,noreferrer");
        } else {
          toast.success("Seña marcada como paga.");
        }
      }

      setConfirm(null);
    } catch (err) {
      if (confirm.kind !== "emails") toast.error(err.message);
    } finally {
      setConfirming(false);
      setMarkingPaidId(null);
    }
  }

  const handleSaveManual = useCallback(
    async (payload) => {
      const row = await createManualAppointment(payload);
      setModal({ open: false, stationId: "", date: null, time: "10:00" });
      if (payload.date) setSelectedDate(payload.date);
      toast.success("Turno agendado.");
      if (payload.client_email && row?.id) {
        supabase.functions
          .invoke("send-appointment-email", {
            body: { appointmentId: row.id, type: "confirmation" },
          })
          .catch(() => {});
      }
    },
    [createManualAppointment, toast]
  );

  const handleMarkPaid = useCallback((app) => setConfirm({ kind: "paid", app }), []);
  const handleMarkRefund = useCallback((app) => setConfirm({ kind: "refund", app }), []);

  const handleSelectPendingTransfer = useCallback((app) => {
    setPendingTransfersOpen(false);
    setMobileMenuOpen(false);
    if (app?.date) {
      setSelectedDate(app.date);
      setViewMode("stations");
      setFilter("transfer_reported");
    }
    setDetailApp(app);
  }, []);

  const handleConfirmPendingTransfer = useCallback((app) => {
    setPendingTransfersOpen(false);
    setMobileMenuOpen(false);
    setConfirm({ kind: "paid", app });
  }, []);
  const handleCancelApp = useCallback((app) => {
    setConfirm({ kind: "cancel", app });
  }, []);
  const handleCancelDay = useCallback(() => {
    setConfirm({ kind: "cancel-day", date: selectedDate, count: dayAppointments.length });
  }, [selectedDate, dayAppointments.length]);
  const handleCloseDetail = useCallback(() => setDetailApp(null), []);
  const handleOpenReschedule = useCallback((app) => {
    setRescheduleApp(app);
  }, []);
  const handleCloseReschedule = useCallback(() => setRescheduleApp(null), []);
  const handleSaveReschedule = useCallback(
    async ({ appointmentId, station_id, date, start_time }) => {
      const previous = rescheduleApp;
      const data = await rescheduleAppointment({
        appointmentId,
        station_id,
        date,
        start_time,
      });
      setRescheduleApp(null);
      if (data?.date) setSelectedDate(data.date);

      const start = String(data?.start_time || start_time).slice(0, 5);
      const stationName =
        stations.find((s) => s.id === (data?.station_id || station_id))?.name ??
        "puesto";

      let emailOk = false;
      if (previous?.client_email) {
        try {
          const { data: mailData, error: mailErr } = await supabase.functions.invoke(
            "send-appointment-email",
            { body: { appointmentId, type: "reschedule" } }
          );
          emailOk = !mailErr && !mailData?.error && mailData?.skipped !== "no_email";
        } catch {
          emailOk = false;
        }
      }

      toast.success(
        emailOk
          ? `Turno reprogramado a ${formatDisplayDate(data.date)} · ${start} hs. Se avisó por email.`
          : `Turno reprogramado a ${formatDisplayDate(data.date)} · ${start} hs.`
      );
      if (previous?.client_email && !emailOk) {
        toast.error("No se pudo enviar el email del cambio de horario.");
      }

      const phone = previous?.client_phone;
      const canWa =
        phone && phone !== "Sin teléfono" && Boolean(whatsappUrl(phone, "x"));
      if (canWa && tenant?.business_name) {
        const day =
          data.date === tomorrowIso
            ? "mañana"
            : data.date === todayIso
              ? "hoy"
              : `el ${formatDisplayDate(data.date)}`;
        const text = `Hola ${previous.client_name}! Reprogramamos tu turno en *${tenant.business_name}* para ${day} a las *${start} hs* (${previous.services?.name ?? "tu servicio"} - ${stationName}). ¡Te esperamos!`;
        const url = whatsappUrl(phone, text);
        if (url) {
          setConfirm({
            kind: "reschedule-wa",
            app: previous,
            url,
            summary: `${formatDisplayDate(data.date)} · ${start} hs`,
          });
        }
      }
    },
    [
      rescheduleApp,
      rescheduleAppointment,
      stations,
      tenant,
      toast,
      tomorrowIso,
      todayIso,
    ]
  );
  const handleCloseBookingModal = useCallback(() => {
    setModal({ open: false, stationId: "", date: null, time: "10:00" });
  }, []);
  const handleCloseConfirm = useCallback(() => {
    if (confirming || sendingEmails) return;
    setConfirm(null);
  }, [confirming, sendingEmails]);
  const openBookingModal = useCallback((opts = {}) => {
    setModal({
      open: true,
      stationId: opts.stationId || "",
      date: opts.date || null,
      time: opts.time || "10:00",
    });
  }, []);
  const handleAddStation = useCallback(
    (id, time) =>
      openBookingModal({
        stationId: id,
        date: selectedDate,
        ...(time ? { time } : {}),
      }),
    [openBookingModal, selectedDate]
  );

  if (loading) {
    return (
      <div className="min-h-screen bg-bg">
        <DashboardSkeleton />
      </div>
    );
  }

  if (error && !tenant) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-bg px-4">
        <div className="w-full max-w-md space-y-5 rounded-3xl border border-line bg-surface p-8 text-center shadow-xl shadow-black/5">
          <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-bad-soft text-bad">
            <CalendarDays className="h-7 w-7" />
          </div>
          <div className="space-y-2">
            <h2 className="text-lg font-bold text-fg">No pudimos cargar tu agenda</h2>
            <p role="alert" className="text-sm leading-6 text-muted">
              {error}
            </p>
          </div>
          <div className="flex flex-col justify-center gap-2 sm:flex-row">
            <button
              onClick={retry}
              className="rounded-xl bg-accent px-5 py-2.5 text-sm font-semibold text-accent-fg shadow-sm transition hover:opacity-90"
            >
              Reintentar
            </button>
            <button
              onClick={() => navigate("/login")}
              className="rounded-xl border border-line px-5 py-2.5 text-sm font-semibold text-fg transition hover:bg-bg"
            >
              Ir al inicio de sesión
            </button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="relative min-h-screen overflow-x-hidden bg-bg text-fg">
      {/* Fondo ambiental sutil */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-x-0 top-0 -z-0 h-72 bg-gradient-to-b from-accent/10 via-accent/5 to-transparent"
      />

      <header className="safe-top sticky top-0 z-30 border-b border-line/80 bg-bg/85 shadow-sm shadow-black/[0.02] backdrop-blur-xl">
        <div className="mx-auto flex max-w-[1600px] items-center justify-between gap-2 px-3 py-2.5 sm:gap-3 sm:px-6 sm:py-3 lg:px-8">
          <div className="flex min-w-0 flex-1 items-center gap-2.5 sm:gap-3">
            <div className="hidden h-10 w-10 shrink-0 items-center justify-center rounded-2xl bg-accent text-accent-fg shadow-md shadow-accent/20 sm:flex">
              <CalendarDays className="h-5 w-5" />
            </div>
            <div className="min-w-0">
              <h1 className="truncate text-sm font-extrabold tracking-tight sm:text-lg">
                {tenant.business_name}
              </h1>
              <p className="hidden items-center gap-1.5 text-[11px] font-medium text-muted sm:flex sm:text-xs">
                <span className="inline-block h-1.5 w-1.5 rounded-full bg-ok" />
                Panel de administración
                <span className="text-line">·</span>
                <span className="truncate">{formatLongDate(selectedDate)}</span>
              </p>
            </div>
          </div>

          <nav aria-label="Acciones" className="flex shrink-0 items-center gap-1.5 sm:gap-2">
            <button
              type="button"
              onClick={() => openBookingModal({ date: selectedDate })}
              className="inline-flex min-h-10 items-center gap-1.5 rounded-xl bg-accent px-3 py-2 text-xs font-bold text-accent-fg shadow-md shadow-accent/20 transition-all duration-200 hover:-translate-y-0.5 hover:shadow-lg hover:shadow-accent/25 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/60 sm:gap-2 sm:px-4 sm:text-sm"
            >
              <Plus className="h-4 w-4" aria-hidden />
              <span className="sm:hidden">Nuevo</span>
              <span className="hidden sm:inline">Nuevo turno</span>
            </button>

            <PendingTransfersMenu
              items={pendingTransferConfirmations}
              open={pendingTransfersOpen}
              onToggle={() => {
                setPendingTransfersOpen((o) => !o);
                setNotifyMenuOpen(false);
                setMobileMenuOpen(false);
                setNotifyPanel(false);
              }}
              onClose={() => setPendingTransfersOpen(false)}
              onSelect={handleSelectPendingTransfer}
              onConfirm={handleConfirmPendingTransfer}
              markingPaidId={markingPaidId}
            />

            <button
              type="button"
              onClick={toggleNotifyPanel}
              className={`relative ${headerBtn}`}
              aria-expanded={notifyPanelOpen}
              aria-controls="notify-history-panel"
              title="Historial de notificaciones"
            >
              <Bell className="h-4 w-4 text-accent-text" aria-hidden />
              <span className="hidden lg:inline">Historial</span>
              {notifyUnread > 0 && (
                <span className="absolute -right-1.5 -top-1.5 inline-flex min-w-5 items-center justify-center rounded-full bg-accent px-1.5 py-0.5 text-[10px] font-extrabold tabular-nums text-accent-fg shadow-sm">
                  {notifyUnread > 99 ? "99+" : notifyUnread}
                </span>
              )}
            </button>

            {/* Acciones secundarias: menú en móvil */}
            <div className="relative md:hidden" ref={mobileMenuRef}>
              <button
                type="button"
                onClick={() => {
                  setMobileMenuOpen((o) => !o);
                  setNotifyMenuOpen(false);
                  setPendingTransfersOpen(false);
                }}
                className={`relative ${headerBtn}`}
                aria-expanded={mobileMenuOpen}
                aria-label={mobileMenuOpen ? "Cerrar menú" : "Abrir menú"}
              >
                {mobileMenuOpen ? <X className="h-4 w-4" /> : <Menu className="h-4 w-4" />}
                {!mobileMenuOpen && pendingTransferConfirmations.length > 0 && (
                  <span className="absolute -right-1 -top-1 inline-flex min-w-4 items-center justify-center rounded-full bg-accent px-1 text-[9px] font-extrabold text-accent-fg">
                    {pendingTransferConfirmations.length > 9
                      ? "9+"
                      : pendingTransferConfirmations.length}
                  </span>
                )}
              </button>

              {mobileMenuOpen && (
                <div
                  role="menu"
                  className="fixed inset-x-3 top-[calc(env(safe-area-inset-top,0px)+3.5rem)] z-50 max-h-[min(70dvh,28rem)] overflow-y-auto rounded-2xl border border-line bg-surface p-2 shadow-xl sm:absolute sm:inset-x-auto sm:right-0 sm:top-auto sm:mt-2 sm:w-72"
                >
                  <a
                    href={publicUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="flex min-h-11 items-center gap-3 rounded-xl px-3 py-2.5 text-sm font-semibold text-fg hover:bg-surface-2"
                    onClick={() => setMobileMenuOpen(false)}
                  >
                    <ExternalLink className="h-4 w-4 text-accent-text" />
                    Agenda pública
                  </a>
                  <button
                    type="button"
                    className="flex min-h-11 w-full items-center gap-3 rounded-xl px-3 py-2.5 text-sm font-semibold text-fg hover:bg-surface-2"
                    onClick={() => {
                      handleCopyLink();
                      setMobileMenuOpen(false);
                    }}
                  >
                    {copied ? <Check className="h-4 w-4 text-ok" /> : <Copy className="h-4 w-4 text-accent-text" />}
                    {copied ? "Link copiado" : "Copiar link"}
                  </button>
                  <Link
                    to="/admin/analytics"
                    className="flex min-h-11 items-center gap-3 rounded-xl px-3 py-2.5 text-sm font-semibold text-fg hover:bg-surface-2"
                    onClick={() => setMobileMenuOpen(false)}
                  >
                    <BarChart3 className="h-4 w-4 text-accent-text" />
                    Analytics
                  </Link>
                  <Link
                    to="/admin/settings"
                    className="flex min-h-11 items-center gap-3 rounded-xl px-3 py-2.5 text-sm font-semibold text-fg hover:bg-surface-2"
                    onClick={() => setMobileMenuOpen(false)}
                  >
                    <Settings className="h-4 w-4 text-accent-text" />
                    Configuración
                  </Link>
                  <div className="my-1 border-t border-line" />
                  <button
                    type="button"
                    className="flex min-h-11 w-full items-center gap-3 rounded-xl px-3 py-2.5 text-sm font-semibold text-fg hover:bg-surface-2"
                    onClick={() => {
                      setMobileMenuOpen(false);
                      setPendingTransfersOpen(true);
                    }}
                  >
                    <Banknote className="h-4 w-4 text-accent-text" />
                    <span className="flex-1 text-left">Señas por confirmar</span>
                    {pendingTransferConfirmations.length > 0 && (
                      <span className="rounded-full bg-accent px-2 py-0.5 text-[10px] font-extrabold tabular-nums text-accent-fg">
                        {pendingTransferConfirmations.length}
                      </span>
                    )}
                  </button>
                  <div className="my-1 border-t border-line" />
                  <p className="px-3 pb-1 pt-2 text-[10px] font-bold uppercase tracking-wide text-muted">
                    Avisos de turnos nuevos
                  </p>
                  <label className="flex min-h-11 cursor-pointer items-center justify-between gap-3 rounded-xl px-3 py-2 hover:bg-surface-2">
                    <span className="text-sm font-semibold">En pantalla</span>
                    <input
                      type="checkbox"
                      className="h-4 w-4 accent-[var(--accent)]"
                      checked={notifyPrefs.toasts}
                      onChange={(e) => updateNotifyPrefs({ toasts: e.target.checked })}
                    />
                  </label>
                  <label className="flex min-h-11 cursor-pointer items-center justify-between gap-3 rounded-xl px-3 py-2 hover:bg-surface-2">
                    <span className="text-sm font-semibold">Sonido</span>
                    <input
                      type="checkbox"
                      className="h-4 w-4 accent-[var(--accent)]"
                      checked={notifyPrefs.sound}
                      onChange={(e) => {
                        const on = e.target.checked;
                        updateNotifyPrefs({ sound: on });
                        if (on) playNotifyChime("created");
                      }}
                    />
                  </label>
                  <label className="flex min-h-11 cursor-pointer items-center justify-between gap-3 rounded-xl px-3 py-2 hover:bg-surface-2">
                    <span className="text-sm font-semibold">Navegador</span>
                    <input
                      type="checkbox"
                      className="h-4 w-4 accent-[var(--accent)]"
                      checked={notifyPrefs.browser}
                      disabled={typeof Notification === "undefined"}
                      onChange={(e) => toggleBrowserNotify(e.target.checked)}
                    />
                  </label>
                  <div className="my-1 border-t border-line" />
                  <button
                    type="button"
                    className="flex min-h-11 w-full items-center gap-3 rounded-xl px-3 py-2.5 text-sm font-semibold text-fg hover:bg-surface-2"
                    onClick={() => {
                      toggle();
                      setMobileMenuOpen(false);
                    }}
                  >
                    {theme === "dark" ? (
                      <Sun className="h-4 w-4 text-accent-text" />
                    ) : (
                      <Moon className="h-4 w-4 text-accent-text" />
                    )}
                    {theme === "dark" ? "Modo claro" : "Modo oscuro"}
                  </button>
                  <button
                    type="button"
                    className="flex min-h-11 w-full items-center gap-3 rounded-xl px-3 py-2.5 text-sm font-semibold text-bad hover:bg-bad-soft"
                    onClick={() => {
                      setMobileMenuOpen(false);
                      handleLogout();
                    }}
                  >
                    <LogOut className="h-4 w-4" />
                    Cerrar sesión
                  </button>
                </div>
              )}
            </div>

            {/* Acciones secundarias: barra en desktop */}
            <div className="hidden items-center gap-2 md:flex">
              <a
                href={publicUrl}
                target="_blank"
                rel="noopener noreferrer"
                className={headerBtn}
                title="Ver agenda pública"
              >
                <ExternalLink className="h-4 w-4 text-accent-text" aria-hidden />
                <span className="hidden lg:inline">Agenda pública</span>
              </a>

              <button
                type="button"
                onClick={handleCopyLink}
                className={headerBtn}
                title="Copiar link para clientes"
              >
                {copied ? (
                  <Check className="h-4 w-4 text-ok" aria-hidden />
                ) : (
                  <Copy className="h-4 w-4 text-accent-text" aria-hidden />
                )}
                <span className="hidden lg:inline">{copied ? "Copiado" : "Copiar link"}</span>
              </button>

              <Link to="/admin/analytics" className={headerBtn} title="Analytics">
                <BarChart3 className="h-4 w-4 text-accent-text" aria-hidden />
                <span className="hidden lg:inline">Analytics</span>
              </Link>

              <Link to="/admin/settings" className={headerBtn} title="Configuración">
                <Settings className="h-4 w-4 text-accent-text" aria-hidden />
                <span className="hidden lg:inline">Configuración</span>
              </Link>

              <div className="relative" ref={notifyMenuRef}>
                <button
                  type="button"
                  onClick={() => {
                    setNotifyMenuOpen((o) => !o);
                    setPendingTransfersOpen(false);
                    setNotifyPanel(false);
                  }}
                  className={headerBtn}
                  aria-expanded={notifyMenuOpen}
                  aria-haspopup="true"
                  title="Configurar avisos de turnos nuevos"
                >
                  {notifyPrefs.toasts || notifyPrefs.sound || notifyPrefs.browser ? (
                    <Bell className="h-4 w-4 text-accent-text" aria-hidden />
                  ) : (
                    <BellOff className="h-4 w-4 text-muted" aria-hidden />
                  )}
                  <span className="hidden lg:inline">Avisos</span>
                </button>

                {notifyMenuOpen && (
                  <div
                    role="menu"
                    className="absolute right-0 z-50 mt-2 w-72 rounded-2xl border border-line bg-surface p-3 shadow-xl"
                  >
                    <p className="px-1 pb-2 text-xs font-bold uppercase tracking-wide text-muted">
                      Avisos de turnos nuevos
                    </p>
                    <div className="space-y-1">
                      <label className="flex cursor-pointer items-center justify-between gap-3 rounded-xl px-2.5 py-2.5 hover:bg-surface-2">
                        <span className="min-w-0">
                          <span className="block text-sm font-semibold text-fg">En pantalla</span>
                          <span className="block text-[11px] text-muted">Mensaje al agendar o pagar seña</span>
                        </span>
                        <input
                          type="checkbox"
                          className="h-4 w-4 accent-[var(--accent)]"
                          checked={notifyPrefs.toasts}
                          onChange={(e) => updateNotifyPrefs({ toasts: e.target.checked })}
                        />
                      </label>
                      <label className="flex cursor-pointer items-center justify-between gap-3 rounded-xl px-2.5 py-2.5 hover:bg-surface-2">
                        <span className="min-w-0">
                          <span className="block text-sm font-semibold text-fg">Sonido</span>
                          <span className="block text-[11px] text-muted">Alerta tipo pedido al local</span>
                        </span>
                        <input
                          type="checkbox"
                          className="h-4 w-4 accent-[var(--accent)]"
                          checked={notifyPrefs.sound}
                          onChange={(e) => {
                            const on = e.target.checked;
                            updateNotifyPrefs({ sound: on });
                            if (on) playNotifyChime("created");
                          }}
                        />
                      </label>
                      <label className="flex cursor-pointer items-center justify-between gap-3 rounded-xl px-2.5 py-2.5 hover:bg-surface-2">
                        <span className="min-w-0">
                          <span className="block text-sm font-semibold text-fg">Navegador</span>
                          <span className="block text-[11px] text-muted">Aunque estés en otra pestaña</span>
                        </span>
                        <input
                          type="checkbox"
                          className="h-4 w-4 accent-[var(--accent)]"
                          checked={notifyPrefs.browser}
                          disabled={typeof Notification === "undefined"}
                          onChange={(e) => toggleBrowserNotify(e.target.checked)}
                        />
                      </label>
                    </div>
                    <button
                      type="button"
                      className="mt-2 w-full rounded-xl border border-line px-3 py-2 text-xs font-semibold text-muted transition hover:bg-surface-2 hover:text-fg"
                      onClick={() => {
                        updateNotifyPrefs({ toasts: false, sound: false, browser: false });
                        toast.info("Avisos desactivados en este dispositivo.");
                      }}
                    >
                      Desactivar todo
                    </button>
                  </div>
                )}
              </div>

              <button
                type="button"
                onClick={toggle}
                className={headerBtn}
                aria-label={theme === "dark" ? "Cambiar a modo claro" : "Cambiar a modo oscuro"}
                title={theme === "dark" ? "Modo claro" : "Modo oscuro"}
              >
                {theme === "dark" ? (
                  <Sun className="h-4 w-4 text-accent-text" />
                ) : (
                  <Moon className="h-4 w-4 text-accent-text" />
                )}
              </button>

              <button
                type="button"
                onClick={handleLogout}
                aria-label="Cerrar sesión"
                title="Cerrar sesión"
                className="inline-flex min-h-10 items-center justify-center rounded-xl border border-line/80 bg-surface/80 px-3 text-muted shadow-sm transition-all hover:border-bad/50 hover:bg-bad-soft hover:text-bad focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-bad/50"
              >
                <LogOut className="h-4 w-4" />
              </button>
            </div>
          </nav>
        </div>
      </header>

      <main className="relative z-10 mx-auto max-w-[1600px] space-y-4 px-3 py-4 sm:space-y-6 sm:px-6 sm:py-7 lg:px-8">
        <OnboardingChecklist
          tenant={tenant}
          servicesCount={services.length}
          schedulesCount={schedulesCount}
          publicUrl={publicUrl}
          onCopyLink={handleCopyLink}
          forceOpen={showWelcome}
        />

        {tenant?.subscription_status && tenant.subscription_status !== "active" && (
          <div
            role="status"
            className="rounded-2xl border border-warn/40 bg-warn-soft px-4 py-3 text-sm text-fg"
          >
            Tu suscripción está en estado <strong>{tenant.subscription_status}</strong>. La agenda
            pública no está visible para clientes hasta reactivarla.
          </div>
        )}

        {error && (
          <div
            role="alert"
            className="flex items-start gap-3 rounded-2xl border border-bad/30 bg-bad-soft px-4 py-3 text-sm text-fg shadow-sm"
          >
            <span className="mt-0.5 h-2 w-2 shrink-0 rounded-full bg-bad" />
            <p>{error}</p>
          </div>
        )}

        {/* Toggle de vista */}
        <section
          aria-label="Modo de agenda"
          className="grid grid-cols-2 gap-1.5 rounded-2xl border border-line/80 bg-surface p-2 shadow-sm sm:flex sm:flex-wrap sm:items-center"
        >
          {VIEWS.map(({ id, label, icon: Icon }) => {
            const active = viewMode === id;
            return (
              <button
                key={id}
                type="button"
                onClick={() => changeViewMode(id)}
                aria-pressed={active}
                className={`inline-flex min-h-10 items-center justify-center gap-1.5 rounded-xl px-2.5 py-2 text-xs font-bold transition sm:flex-none sm:gap-2 sm:px-3 ${
                  active
                    ? "bg-accent text-accent-fg shadow-sm shadow-accent/20"
                    : "text-muted hover:bg-surface-2 hover:text-fg"
                }`}
              >
                <Icon className="h-4 w-4 shrink-0" aria-hidden />
                {label}
              </button>
            );
          })}
        </section>

        {(viewMode === "stations" || viewMode === "day") && (
          <section className="rounded-2xl border border-line/80 bg-surface p-3 shadow-sm shadow-black/[0.02] sm:p-4">
            <DayToolbar
              selectedDate={selectedDate}
              todayIso={todayIso}
              tomorrowIso={tomorrowIso}
              onChange={setSelectedDate}
              onShift={(d) => setSelectedDate((cur) => shiftISODate(cur, d))}
              filters={viewMode === "stations" ? filters : undefined}
              activeFilter={filter}
              onFilter={setFilter}
              dayCount={dayAppointments.length}
              onCancelDay={handleCancelDay}
              onOpenSettings={() => setCalendarSettingsOpen(true)}
            />
          </section>
        )}

        {viewMode === "day" && (
          <DayCalendarView
            selectedDate={selectedDate}
            todayIso={todayIso}
            appointments={appointments}
            stations={stations}
            schedules={schedules}
            scheduleBlocks={scheduleBlocks}
            loading={loadingAppointments}
            nowMinutes={isToday ? clock.minutes : null}
            calendarPrefs={calendarPrefs}
            onShiftDay={(delta) =>
              setSelectedDate((cur) => shiftISODate(cur, delta))
            }
            onGoToday={() => setSelectedDate(todayIso)}
            onSlotClick={({ date, time, stationId }) =>
              openBookingModal({ date, time, stationId })
            }
            onAppointmentClick={(app) => setDetailApp(app)}
            onRename={handleRename}
          />
        )}

        {viewMode === "week" && (
          <WeekCalendarView
            selectedDate={selectedDate}
            todayIso={todayIso}
            appointments={appointments}
            stations={stations}
            schedules={schedules}
            loading={loadingAppointments}
            calendarPrefs={calendarPrefs}
            onSelectDate={setSelectedDate}
            onShiftWeek={(delta) =>
              setSelectedDate((cur) => shiftWeekFromDate(cur, delta))
            }
            onSlotClick={({ date, time }) => openBookingModal({ date, time })}
            onAppointmentClick={(app) => setDetailApp(app)}
          />
        )}

        {viewMode === "month" && (
          <MonthCalendarView
            selectedDate={selectedDate}
            todayIso={todayIso}
            appointments={appointments}
            loading={loadingAppointments}
            onSelectDate={setSelectedDate}
            onOpenWeek={(iso) => {
              setSelectedDate(iso);
              changeViewMode("week");
            }}
            onAddDay={(iso) => openBookingModal({ date: iso, time: "10:00" })}
            onShiftMonth={(delta) =>
              setSelectedDate((cur) => shiftMonth(cur, delta))
            }
          />
        )}

        {viewMode === "stations" && (
          <section className="space-y-4">
            <div className="flex flex-wrap items-end justify-between gap-3 px-1">
              <div>
                <h3 className="text-base font-extrabold tracking-tight sm:text-lg">
                  Calendario por puesto
                </h3>
                <p className="mt-1 text-xs text-muted sm:text-sm">
                  Cada puesto muestra la agenda del día. Tocá un hueco para agendar o un
                  turno para ver el detalle.
                </p>
              </div>
              {stations.length > 0 && (
                <span className="rounded-full border border-line bg-surface px-3 py-1 text-xs font-semibold text-muted">
                  {stations.length}{" "}
                  {stations.length === 1 ? "puesto activo" : "puestos activos"}
                </span>
              )}
            </div>

            {stations.length === 0 ? (
              <div className="overflow-hidden rounded-3xl border border-dashed border-line bg-surface px-5 py-12 text-center shadow-sm">
                <div className="mx-auto flex h-16 w-16 items-center justify-center rounded-2xl bg-accent/10 text-accent-text">
                  <CalendarDays className="h-8 w-8" />
                </div>
                <h4 className="mt-5 text-base font-bold">Todavía no tenés puestos activos</h4>
                <p className="mx-auto mt-2 max-w-sm text-sm leading-6 text-muted">
                  Creá tu primer puesto de atención para organizar la agenda y empezar a recibir
                  turnos.
                </p>
                <Link
                  to="/admin/settings"
                  className="mt-6 inline-flex items-center gap-2 rounded-xl bg-accent px-4 py-2.5 text-sm font-bold text-accent-fg shadow-md shadow-accent/20 transition hover:-translate-y-0.5 hover:shadow-lg"
                >
                  Configurar puestos
                  <ArrowUpRight className="h-4 w-4" />
                </Link>
              </div>
            ) : (
              <div className="grid grid-cols-1 gap-4 lg:grid-cols-2 2xl:grid-cols-3">
                {columns.map(({ station, list }) => (
                  <StationColumn
                    key={station.id}
                    station={station}
                    appointments={list}
                    selectedDate={selectedDate}
                    schedules={schedules}
                    scheduleBlocks={scheduleBlocks}
                    isToday={isToday}
                    nowMinutes={isToday ? clock.minutes : null}
                    calendarPrefs={calendarPrefs}
                    emptyLabel={
                      filter === "all"
                        ? "Sin turnos para este día"
                        : "Sin turnos con este filtro"
                    }
                    onAdd={handleAddStation}
                    onRename={handleRename}
                    onAppointmentClick={(app) => setDetailApp(app)}
                  />
                ))}
              </div>
            )}
          </section>
        )}

        {/* Encabezado de la jornada */}
        <section className="relative overflow-hidden rounded-3xl border border-line/80 bg-surface p-5 shadow-sm shadow-black/[0.03] sm:p-6 lg:p-7">
          <div
            aria-hidden="true"
            className="pointer-events-none absolute -right-12 -top-20 h-56 w-56 rounded-full bg-accent/10 blur-3xl"
          />
          <div className="relative flex flex-col justify-between gap-5 md:flex-row md:items-center">
            <div className="min-w-0 space-y-2">
              <div className="inline-flex items-center gap-2 rounded-full border border-accent/20 bg-accent/10 px-3 py-1 text-[11px] font-bold uppercase tracking-wider text-accent-text">
                <Sparkles className="h-3.5 w-3.5" />
                Tu agenda
              </div>
              <div>
                <h2 className="text-2xl font-extrabold tracking-tight sm:text-3xl">
                  {isToday ? "¡Hola! Este es tu día" : isTomorrow ? "Prepará tu jornada" : "Agenda de turnos"}
                </h2>
                <p className="mt-1.5 text-sm text-muted sm:text-base">
                  {formatLongDate(selectedDate)}
                  <span className="mx-2 text-line">·</span>
                  {stats.total} {stats.total === 1 ? "turno agendado" : "turnos agendados"}
                </p>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-3">
              <div className="rounded-2xl border border-line/80 bg-bg/70 px-4 py-3">
                <p className="text-[10px] font-bold uppercase tracking-wider text-muted">
                  {isToday ? "Turnos restantes" : "Turnos del día"}
                </p>
                <p className="mt-1 text-2xl font-extrabold tabular-nums">
                  {isToday ? stats.upcoming : stats.total}
                </p>
              </div>
              <div className="flex items-center gap-2 rounded-2xl border border-line/80 bg-bg/70 px-4 py-3">
                <span
                  className={`h-2.5 w-2.5 rounded-full ${loadingAppointments ? "animate-pulse bg-accent" : "bg-ok"}`}
                />
                <div>
                  <p className="text-xs font-bold">
                    {loadingAppointments ? "Actualizando" : "Agenda sincronizada"}
                  </p>
                  <p className="text-[10px] text-muted">
                    {loadingAppointments ? "Un momento..." : "Información actualizada"}
                  </p>
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* Indicadores */}
        <section aria-label="Resumen de turnos" className="space-y-3">
          <div className="flex items-center justify-between px-1">
            <div>
              <h3 className="text-sm font-bold tracking-tight sm:text-base">Resumen de actividad</h3>
              <p className="mt-0.5 text-xs text-muted">Estado general de tus reservas</p>
            </div>
          </div>
          <StatsCards stats={stats} />
        </section>
      </main>

      <ManualBookingModal
        open={modal.open}
        date={modal.date || selectedDate}
        stations={stations}
        services={services}
        clientFields={clientFields}
        defaultStationId={modal.stationId}
        defaultTime={modal.time || "10:00"}
        onClose={handleCloseBookingModal}
        onSave={handleSaveManual}
      />

      <NotificationHistoryPanel
        open={notifyPanelOpen}
        items={notifyHistory}
        onClose={closeNotifyPanel}
        onSelect={handleSelectNotifyItem}
        onMarkAllRead={handleMarkAllNotifyRead}
        onClear={handleClearNotifyHistory}
      />

      <AppointmentDetailModal
        open={Boolean(detailApp)}
        app={detailApp}
        stationName={
          stations.find((s) => s.id === detailApp?.station_id)?.name ?? ""
        }
        clientFields={clientFields}
        markingPaid={markingPaidId === detailApp?.id}
        emailSending={emailSendingId === detailApp?.id}
        onClose={handleCloseDetail}
        onRemind={(app) => {
          const stationName =
            stations.find((s) => s.id === app.station_id)?.name ?? "puesto";
          handleRemind(app, stationName);
        }}
        onEmailRemind={handleEmailRemind}
        onMarkPaid={handleMarkPaid}
        onMarkRefund={handleMarkRefund}
        onReschedule={handleOpenReschedule}
        onCancel={handleCancelApp}
      />

      <RescheduleModal
        open={Boolean(rescheduleApp)}
        appointment={rescheduleApp}
        stations={stations}
        schedules={schedules}
        scheduleBlocks={scheduleBlocks}
        appointments={appointments}
        timeZone={tenant?.timezone || DEFAULT_TIMEZONE}
        onClose={handleCloseReschedule}
        onSave={handleSaveReschedule}
      />

      <CalendarSettingsModal
        open={calendarSettingsOpen}
        prefs={calendarPrefs}
        onClose={() => setCalendarSettingsOpen(false)}
        onSave={(next) => {
          const defaults = getDefaultCalendarPrefs();
          const isDefault = Object.keys(defaults).every(
            (key) => next?.[key] === defaults[key]
          );
          setCalendarPrefs(
            isDefault ? resetCalendarPrefs() : saveCalendarPrefs(next)
          );
          setCalendarSettingsOpen(false);
          toast.success(
            isDefault
              ? "Calendario restablecido a los valores predeterminados."
              : "Preferencias del calendario guardadas."
          );
        }}
      />

      <ConfirmDialog
        open={Boolean(confirm)}
        loading={confirming || sendingEmails}
        danger={
          confirm?.kind === "cancel" ||
          confirm?.kind === "cancel-day" ||
          confirm?.kind === "refund"
        }
        title={
          confirm?.kind === "emails"
            ? "¿Enviar emails de mañana?"
            : confirm?.kind === "cancel-day"
              ? "¿Cancelar todos los turnos del día?"
              : confirm?.kind === "cancel"
                ? "¿Cancelar este turno?"
                : confirm?.kind === "refund"
                  ? "¿Marcar la seña como devuelta?"
                  : confirm?.kind === "reschedule-wa"
                    ? "¿Avisar el cambio por WhatsApp?"
                    : confirm?.app?.transfer_reported_at ||
                        confirm?.app?.deposit_method === "alias"
                      ? "¿Confirmar transferencia de seña?"
                      : "¿Marcar la seña como paga?"
        }
        description={
          confirm?.kind === "emails"
            ? "Se enviará un recordatorio por email a los clientes con turno mañana que todavía no lo recibieron."
            : confirm?.kind === "cancel-day"
              ? `Se van a cancelar ${confirm.count} ${
                  confirm.count === 1 ? "turno" : "turnos"
                } del ${formatLongDate(confirm.date)}. Los clientes con email recibirán un aviso.`
              : confirm?.kind === "cancel"
                ? `${confirm.app.client_name} · ${confirm.app.start_time.slice(0, 5)} hs · ${confirm.app.services?.name ?? ""}${
                    confirm.app.client_email
                      ? " · Se enviará un email al cliente."
                      : " · Sin email: no se podrá avisar."
                  }`
                : confirm?.kind === "reschedule-wa"
                  ? `${confirm.app.client_name} · nuevo horario ${confirm.summary}. Se abrirá WhatsApp con el mensaje listo.`
                  : confirm?.kind === "paid"
                    ? `${confirm.app.client_name} · ${confirm.app.start_time.slice(0, 5)} hs · ${confirm.app.services?.name ?? ""}${
                        confirm.app.transfer_reference
                          ? ` · Ref: ${confirm.app.transfer_reference}`
                          : ""
                      }${
                        confirm.app.deposit_method === "alias"
                          ? " · Se confirmará la transferencia y avisaremos al cliente por email/WhatsApp."
                          : " · Se marcará la seña como paga."
                      }`
                    : confirm
                      ? `${confirm.app.client_name} · ${confirm.app.start_time.slice(0, 5)} hs · ${confirm.app.services?.name ?? ""}`
                      : ""
        }
        confirmLabel={
          confirm?.kind === "emails"
            ? "Sí, enviar emails"
            : confirm?.kind === "cancel-day"
              ? "Sí, cancelar todos"
              : confirm?.kind === "cancel"
                ? "Sí, cancelar turno"
                : confirm?.kind === "refund"
                  ? "Sí, ya la devolví"
                  : confirm?.kind === "reschedule-wa"
                    ? "Abrir WhatsApp"
                    : confirm?.app?.deposit_method === "alias"
                      ? "Sí, acredité la transferencia"
                      : "Sí, marcar paga"
        }
        cancelLabel={confirm?.kind === "reschedule-wa" ? "Ahora no" : "Volver"}
        onConfirm={runConfirm}
        onCancel={handleCloseConfirm}
      >
        {(confirm?.kind === "cancel" || confirm?.kind === "cancel-day") && (
          <div>
            <label htmlFor="cancel-reason" className="mb-1.5 block text-xs font-semibold text-fg">
              Motivo{" "}
              <span className="font-normal text-muted">(opcional, va en el email)</span>
            </label>
            <textarea
              key={confirm.kind === "cancel" ? confirm.app.id : `day-${confirm.date}`}
              id="cancel-reason"
              ref={cancelReasonRef}
              rows={3}
              maxLength={500}
              defaultValue=""
              disabled={confirming}
              placeholder="Ej. El profesional no puede atender ese día"
              className="w-full resize-none rounded-xl border border-line bg-bg px-3 py-2.5 text-sm text-fg placeholder:text-muted/70 focus:border-accent focus:outline-none focus:ring-2 focus:ring-accent/15 disabled:opacity-50"
            />
          </div>
        )}
      </ConfirmDialog>
    </div>
  );
}
