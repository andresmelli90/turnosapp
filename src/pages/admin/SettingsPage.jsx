import { useEffect, useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import {
  ArrowLeft,
  Check,
  CreditCard,
  Edit2,
  Plus,
  Power,
  Save,
  Scissors,
  Trash2,
  Users,
  Store,
  Unplug,
  X,
  Clock,
  Contact,
  ExternalLink,
} from "lucide-react";
import { supabase } from "../../lib/supabase";
import { ScheduleEditor } from "./ScheduleEditor";
import { ScheduleBlocksEditor } from "./ScheduleBlocksEditor";
import { ClientSettingsPanel } from "./ClientSettingsPanel";
import { updateStationName } from "../../lib/stations";
import { Spinner } from "../../components/ui/Skeleton";
import { ConfirmDialog } from "../../components/ui/ConfirmDialog";
import { useToast } from "../../components/ui/Toast";
import { AR_PROVINCES } from "../../lib/argentinaLocations";
import {
  BUSINESS_CATEGORIES,
  normalizeCategories,
} from "../../lib/businessCategories";
import { AddressAutocomplete } from "../../components/admin/AddressAutocomplete";

const INPUT_CLASS =
  "w-full rounded-xl border border-line bg-bg px-3.5 py-2.5 text-sm text-fg placeholder:text-muted/70 focus:border-accent focus:outline-none focus:ring-2 focus:ring-accent/15";

const PRIMARY_BTN =
  "inline-flex items-center justify-center gap-2 rounded-xl bg-accent px-4 py-2.5 text-sm font-bold text-accent-fg disabled:opacity-50";

const RESERVED_SLUGS = [
  "login",
  "admin",
  "api",
  "assets",
  "cancel",
  "analytics",
  "staff",
  "pago",
  "confirmacion",
  "gestionar",
  "negocios",
];

const TIMEZONE_OPTIONS = [
  "America/Argentina/Buenos_Aires",
  "America/Argentina/Cordoba",
  "America/Argentina/Mendoza",
  "America/Argentina/Salta",
  "America/Santiago",
  "America/Sao_Paulo",
  "America/Montevideo",
  "America/Mexico_City",
  "UTC",
];

const TABS = [
  { id: "comercio", label: "Comercio", icon: Store },
  { id: "cliente", label: "Cliente", icon: Contact },
  { id: "puestos", label: "Puestos", icon: Users },
  { id: "servicios", label: "Servicios", icon: Scissors },
  { id: "horarios", label: "Horarios", icon: Clock },
];

function depositModeFromBool(val) {
  if (val === true) return "true";
  if (val === false) return "false";
  return "inherit";
}

function depositBoolFromMode(mode) {
  if (mode === "true") return true;
  if (mode === "false") return false;
  return null;
}

function Switch({ checked, onChange, id }) {
  return (
    <button
      type="button"
      id={id}
      role="switch"
      aria-checked={checked}
      onClick={() => onChange(!checked)}
      className={`relative inline-flex h-7 w-12 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors ${
        checked ? "bg-accent" : "bg-surface-2"
      }`}
    >
      <span
        className={`pointer-events-none inline-block h-6 w-6 transform rounded-full bg-surface shadow-sm transition ${
          checked ? "translate-x-5" : "translate-x-0"
        }`}
      />
    </button>
  );
}

const VALID_TABS = new Set(["comercio", "cliente", "puestos", "servicios", "horarios"]);

export function SettingsPage() {
  const navigate = useNavigate();
  const toast = useToast();
  const [searchParams, setSearchParams] = useSearchParams();
  const tabFromUrl = searchParams.get("tab");

  const [loading, setLoading] = useState(true);
  const [tab, setTab] = useState(() =>
    VALID_TABS.has(tabFromUrl) ? tabFromUrl : "comercio"
  );

  useEffect(() => {
    if (VALID_TABS.has(tabFromUrl)) setTab(tabFromUrl);
  }, [tabFromUrl]);

  function selectTab(id) {
    setTab(id);
    setSearchParams({ tab: id }, { replace: true });
  }
  const [tenant, setTenant] = useState(null);
  const [stations, setStations] = useState([]);
  const [services, setServices] = useState([]);

  const [businessName, setBusinessName] = useState("");
  const [slug, setSlug] = useState("");
  const [phone, setPhone] = useState("");
  const [timezone, setTimezone] = useState("America/Argentina/Buenos_Aires");
  const [bookingWindowDays, setBookingWindowDays] = useState(14);
  const [address, setAddress] = useState("");
  const [province, setProvince] = useState("");
  const [city, setCity] = useState("");
  const [lat, setLat] = useState(null);
  const [lng, setLng] = useState(null);
  const [logoUrl, setLogoUrl] = useState("");
  const [notifyEmail, setNotifyEmail] = useState("");
  const [askClientEmail, setAskClientEmail] = useState(true);
  const [requireClientEmail, setRequireClientEmail] = useState(false);
  const [askClientPhone, setAskClientPhone] = useState(true);
  const [requireClientPhone, setRequireClientPhone] = useState(false);
  const [allowStationChoice, setAllowStationChoice] = useState(true);
  const [requireDeposit, setRequireDeposit] = useState(false);
  const [defaultDepositAmount, setDefaultDepositAmount] = useState("");
  const [aliasTransferEnabled, setAliasTransferEnabled] = useState(false);
  const [transferAlias, setTransferAlias] = useState("");
  const [transferHolderName, setTransferHolderName] = useState("");
  const [transferCuit, setTransferCuit] = useState("");
  const [transferNotes, setTransferNotes] = useState("");
  const [listedInDirectory, setListedInDirectory] = useState(false);
  const [categories, setCategories] = useState([]);
  const [savingTenant, setSavingTenant] = useState(false);
  const [tenantSavedMsg, setTenantSavedMsg] = useState(false);
  const [mpConnecting, setMpConnecting] = useState(false);
  const [mpDisconnecting, setMpDisconnecting] = useState(false);
  const [mpDisconnectConfirm, setMpDisconnectConfirm] = useState(false);

  const [newStationName, setNewStationName] = useState("");
  const [addingStation, setAddingStation] = useState(false);

  const [newServiceName, setNewServiceName] = useState("");
  const [newServiceDuration, setNewServiceDuration] = useState(30);
  const [newServicePrice, setNewServicePrice] = useState("");
  const [newServiceDepositMode, setNewServiceDepositMode] = useState("inherit");
  const [newServiceDepositAmount, setNewServiceDepositAmount] = useState("");
  const [addingService, setAddingService] = useState(false);

  const [editingServiceId, setEditingServiceId] = useState(null);
  const [editServiceForm, setEditServiceForm] = useState({
    name: "",
    duration_minutes: 30,
    price: 0,
    deposit_mode: "inherit",
    deposit_amount: "",
  });

  const [errorMsg, setErrorMsg] = useState(null);
  const [schedules, setSchedules] = useState([]);
  const [scheduleBlocks, setScheduleBlocks] = useState([]);
  const [savingBlocks, setSavingBlocks] = useState(false);
  const [savingSchedules, setSavingSchedules] = useState(false);
  const [clientFields, setClientFields] = useState([]);
  const [savingContactFlags, setSavingContactFlags] = useState(false);
  const [contactFlagsSaved, setContactFlagsSaved] = useState(false);

  const [editingStationId, setEditingStationId] = useState(null);
  const [editStationName, setEditStationName] = useState("");
  const [savingStationId, setSavingStationId] = useState(null);
  const [deleteStationConfirm, setDeleteStationConfirm] = useState(null);
  const [deleteStationError, setDeleteStationError] = useState(null);
  const [deletingStation, setDeletingStation] = useState(false);

  const subscriptionActive = tenant?.subscription_status === "active";
  const mpConnected = Boolean(tenant?.mp_connected_at);

  useEffect(() => {
    const mp = searchParams.get("mp");
    if (!mp) return;
    if (mp === "ok") {
      toast.success("Mercado Pago conectado. Las señas irán a tu cuenta.");
    } else {
      const reason = searchParams.get("reason");
      toast.error(
        reason === "expired"
          ? "La autorización expiró. Probá de nuevo."
          : "No se pudo conectar Mercado Pago. Probá de nuevo."
      );
    }
    const next = new URLSearchParams(searchParams);
    next.delete("mp");
    next.delete("reason");
    if (!next.get("tab")) next.set("tab", "comercio");
    setSearchParams(next, { replace: true });
  }, [searchParams, setSearchParams, toast]);

  useEffect(() => {
    async function loadSettings() {
      setLoading(true);
      setErrorMsg(null);

      try {
        const {
          data: { user },
          error: authErr,
        } = await supabase.auth.getUser();

        if (authErr || !user) {
          navigate("/login", { replace: true });
          return;
        }

        const { data: tenantData, error: tenantErr } = await supabase
          .from("tenants")
          .select("*")
          .eq("user_id", user.id)
          .single();

        if (tenantErr || !tenantData) {
          throw new Error("No se encontró el comercio.");
        }

        const [stRes, srvRes, schRes, fieldsRes, blocksRes] = await Promise.all([
          supabase
            .from("stations")
            .select("*")
            .eq("tenant_id", tenantData.id)
            .order("created_at", { ascending: true }),
          supabase
            .from("services")
            .select("*")
            .eq("tenant_id", tenantData.id)
            .order("created_at", { ascending: true }),
          supabase
            .from("schedules")
            .select("*")
            .eq("tenant_id", tenantData.id),
          supabase
            .from("client_form_fields")
            .select("*")
            .eq("tenant_id", tenantData.id)
            .order("sort_order", { ascending: true }),
          supabase
            .from("schedule_blocks")
            .select(
              "id, tenant_id, station_id, start_date, end_date, start_time, end_time, title, created_at"
            )
            .eq("tenant_id", tenantData.id)
            .order("start_date", { ascending: true }),
        ]);

        setTenant(tenantData);
        setClientFields(fieldsRes.data ?? []);
        setBusinessName(tenantData.business_name);
        setSlug(tenantData.slug);
        setPhone(tenantData.phone ?? "");
        setTimezone(tenantData.timezone || "America/Argentina/Buenos_Aires");
        setBookingWindowDays(Number(tenantData.booking_window_days) || 14);
        setAddress(tenantData.address ?? "");
        setProvince(tenantData.province ?? "");
        setCity(tenantData.city ?? "");
        setLat(
          Number.isFinite(Number(tenantData.lat)) ? Number(tenantData.lat) : null
        );
        setLng(
          Number.isFinite(Number(tenantData.lng)) ? Number(tenantData.lng) : null
        );
        setLogoUrl(tenantData.logo_url ?? "");
        setNotifyEmail(tenantData.notify_email ?? "");
        setAskClientEmail(tenantData.ask_client_email !== false);
        setRequireClientEmail(Boolean(tenantData.require_client_email));
        setAskClientPhone(tenantData.ask_client_phone !== false);
        setRequireClientPhone(Boolean(tenantData.require_client_phone));
        setAllowStationChoice(Boolean(tenantData.allow_station_choice));
        setRequireDeposit(Boolean(tenantData.require_deposit));
        setDefaultDepositAmount(
          tenantData.default_deposit_amount ? String(tenantData.default_deposit_amount) : ""
        );
        setAliasTransferEnabled(Boolean(tenantData.alias_transfer_enabled));
        setTransferAlias(tenantData.transfer_alias ?? "");
        setTransferHolderName(tenantData.transfer_holder_name ?? "");
        setTransferCuit(tenantData.transfer_cuit ?? "");
        setTransferNotes(tenantData.transfer_notes ?? "");
        setListedInDirectory(Boolean(tenantData.listed_in_directory));
        setCategories(normalizeCategories(tenantData.categories));

        setStations(stRes.data ?? []);
        setServices(srvRes.data ?? []);
        setSchedules(schRes.data ?? []);
        setScheduleBlocks(blocksRes.error ? [] : blocksRes.data ?? []);
      } catch (err) {
        setErrorMsg(err.message);
      } finally {
        setLoading(false);
      }
    }

    loadSettings();
  }, [navigate]);

  async function handleConnectMp() {
    setMpConnecting(true);
    setErrorMsg(null);
    try {
      const { data, error } = await supabase.functions.invoke("mp-oauth-start", {
        body: {},
      });
      if (error) throw new Error(error.message || "No se pudo iniciar la vinculación.");
      if (data?.error) throw new Error(data.error);
      if (!data?.authUrl) throw new Error("Respuesta inválida del servidor.");
      window.location.assign(data.authUrl);
    } catch (err) {
      setMpConnecting(false);
      setErrorMsg(err.message || "No se pudo conectar Mercado Pago.");
      toast.error(err.message || "No se pudo conectar Mercado Pago.");
    }
  }

  async function handleDisconnectMp() {
    setMpDisconnecting(true);
    setErrorMsg(null);
    try {
      const { data, error } = await supabase.functions.invoke("mp-oauth-disconnect", {
        body: {},
      });
      if (error) throw new Error(error.message || "No se pudo desconectar.");
      if (data?.error) throw new Error(data.error);
      setTenant((prev) =>
        prev
          ? {
              ...prev,
              mp_connected_at: null,
              mp_nickname: null,
              mp_collector_id: null,
            }
          : prev
      );
      setMpDisconnectConfirm(false);
      toast.success("Mercado Pago desconectado.");
    } catch (err) {
      setErrorMsg(err.message || "No se pudo desconectar Mercado Pago.");
      toast.error(err.message || "No se pudo desconectar Mercado Pago.");
    } finally {
      setMpDisconnecting(false);
    }
  }

  async function handleSaveContactFlags() {
    if (!tenant) return;
    setSavingContactFlags(true);
    setErrorMsg(null);
    setContactFlagsSaved(false);
    const { data, error } = await supabase
      .from("tenants")
      .update({
        ask_client_email: askClientEmail,
        require_client_email: askClientEmail && requireClientEmail,
        ask_client_phone: askClientPhone,
        require_client_phone: askClientPhone && requireClientPhone,
      })
      .eq("id", tenant.id)
      .select()
      .single();
    setSavingContactFlags(false);
    if (error) {
      setErrorMsg("No se pudieron guardar los datos de contacto.");
      return;
    }
    setTenant(data);
    setAskClientEmail(data.ask_client_email !== false);
    setRequireClientEmail(Boolean(data.require_client_email));
    setAskClientPhone(data.ask_client_phone !== false);
    setRequireClientPhone(Boolean(data.require_client_phone));
    setContactFlagsSaved(true);
    setTimeout(() => setContactFlagsSaved(false), 2500);
  }

  async function handleSaveTenant(e) {
    e.preventDefault();
    if (!tenant || !businessName.trim() || !slug.trim()) return;

    setSavingTenant(true);
    setErrorMsg(null);
    setTenantSavedMsg(false);

    const cleanSlug = slug
      .toLowerCase()
      .trim()
      .replace(/[^a-z0-9-]+/g, "-")
      .replace(/^-+|-+$/g, "");

    if (RESERVED_SLUGS.includes(cleanSlug) || cleanSlug.length < 3) {
      setSavingTenant(false);
      setErrorMsg(
        "Ese enlace no está permitido. Usá al menos 3 caracteres y evitá nombres reservados (login, admin, etc.)."
      );
      return;
    }

    const parsedDefaultDeposit = requireDeposit
      ? Math.max(0, Number(defaultDepositAmount) || 0)
      : 0;

    const parsedBookingWindow = Math.min(60, Math.max(7, Number(bookingWindowDays) || 14));
    const cleanAlias = transferAlias.trim();
    const aliasEnabled = Boolean(aliasTransferEnabled && cleanAlias);

    if (aliasTransferEnabled && !cleanAlias) {
      setSavingTenant(false);
      setErrorMsg("Para habilitar transferencia por alias, cargá el alias o CBU/CVU.");
      return;
    }

    const { data, error } = await supabase
      .from("tenants")
      .update({
        business_name: businessName.trim(),
        slug: cleanSlug,
        phone: phone.trim() || null,
        timezone,
        booking_window_days: parsedBookingWindow,
        address: address.trim() || null,
        province: province.trim() || null,
        city: city.trim() || null,
        lat: Number.isFinite(Number(lat)) ? Number(lat) : null,
        lng: Number.isFinite(Number(lng)) ? Number(lng) : null,
        logo_url: logoUrl.trim() || null,
        notify_email: notifyEmail.trim() || null,
        allow_station_choice: allowStationChoice,
        require_deposit: requireDeposit,
        default_deposit_amount: parsedDefaultDeposit,
        alias_transfer_enabled: aliasEnabled,
        transfer_alias: cleanAlias || null,
        transfer_holder_name: transferHolderName.trim() || null,
        transfer_cuit: transferCuit.trim() || null,
        transfer_notes: transferNotes.trim() || null,
        listed_in_directory: listedInDirectory,
        categories: normalizeCategories(categories),
      })
      .eq("id", tenant.id)
      .select()
      .single();

    setSavingTenant(false);

    if (error) {
      setErrorMsg(
        error.code === "23505"
          ? "Ese enlace (slug) ya está en uso por otro comercio."
          : "No se pudieron guardar los cambios."
      );
      return;
    }

    setTenant(data);
    setSlug(data.slug);
    setTimezone(data.timezone || timezone);
    setBookingWindowDays(Number(data.booking_window_days) || parsedBookingWindow);
    setAddress(data.address ?? "");
    setProvince(data.province ?? "");
    setCity(data.city ?? "");
    setLat(Number.isFinite(Number(data.lat)) ? Number(data.lat) : null);
    setLng(Number.isFinite(Number(data.lng)) ? Number(data.lng) : null);
    setLogoUrl(data.logo_url ?? "");
    setNotifyEmail(data.notify_email ?? "");
    setDefaultDepositAmount(
      data.default_deposit_amount ? String(data.default_deposit_amount) : ""
    );
    setAliasTransferEnabled(Boolean(data.alias_transfer_enabled));
    setTransferAlias(data.transfer_alias ?? "");
    setTransferHolderName(data.transfer_holder_name ?? "");
    setTransferCuit(data.transfer_cuit ?? "");
    setTransferNotes(data.transfer_notes ?? "");
    setListedInDirectory(Boolean(data.listed_in_directory));
    setCategories(normalizeCategories(data.categories));
    setTenantSavedMsg(true);
    setTimeout(() => setTenantSavedMsg(false), 2500);
  }

  async function handleAddStation(e) {
    e.preventDefault();
    if (!tenant || !newStationName.trim()) return;

    setAddingStation(true);
    setErrorMsg(null);

    const { data, error } = await supabase
      .from("stations")
      .insert([
        {
          tenant_id: tenant.id,
          name: newStationName.trim(),
          is_active: true,
        },
      ])
      .select()
      .single();

    setAddingStation(false);

    if (error) {
      setErrorMsg("No se pudo agregar la estación.");
      return;
    }

    setStations((prev) => [...prev, data]);
    setNewStationName("");
  }

  function startEditingStation(station) {
    setErrorMsg(null);
    setEditingStationId(station.id);
    setEditStationName(station.name);
  }

  function cancelEditingStation() {
    setEditingStationId(null);
    setEditStationName("");
  }

  async function handleSaveStationEdit(stationId) {
    if (!editStationName.trim()) {
      setErrorMsg("El nombre del puesto no puede estar vacío.");
      return;
    }

    setSavingStationId(stationId);
    setErrorMsg(null);

    try {
      const updated = await updateStationName(stationId, editStationName);
      setStations((prev) =>
        prev.map((s) => (s.id === stationId ? { ...s, ...updated } : s))
      );
      setEditingStationId(null);
      setEditStationName("");
    } catch (err) {
      setErrorMsg(err.message);
    } finally {
      setSavingStationId(null);
    }
  }

  async function handleToggleStation(station) {
    const activeCount = stations.filter((s) => s.is_active).length;
    if (station.is_active && activeCount <= 1) {
      setErrorMsg("Debe quedar al menos 1 estación activa en el local.");
      return;
    }

    setErrorMsg(null);
    const nextState = !station.is_active;

    const { error } = await supabase
      .from("stations")
      .update({ is_active: nextState })
      .eq("id", station.id);

    if (error) {
      setErrorMsg("No se pudo actualizar el estado de la estación.");
      return;
    }

    setStations((prev) =>
      prev.map((s) => (s.id === station.id ? { ...s, is_active: nextState } : s))
    );
  }

  async function requestDeleteStation(station) {
    setErrorMsg(null);
    if (stations.length <= 1) {
      setErrorMsg("Debe quedar al menos 1 puesto en el local.");
      return;
    }

    const { count, error } = await supabase
      .from("appointments")
      .select("id", { count: "exact", head: true })
      .eq("station_id", station.id);

    if (error) {
      setErrorMsg("No se pudo verificar los turnos del puesto.");
      return;
    }

    const others = stations.filter((s) => s.id !== station.id);
    setDeleteStationError(null);
    setDeleteStationConfirm({
      station,
      appointmentCount: count ?? 0,
      mode: (count ?? 0) > 0 ? "reassign" : "delete",
      targetStationId: others.find((s) => s.is_active)?.id || others[0]?.id || "",
    });
  }

  async function confirmDeleteStation() {
    if (!deleteStationConfirm) return;

    const hasAppts = deleteStationConfirm.appointmentCount > 0;
    const reassign =
      hasAppts && deleteStationConfirm.mode === "reassign";

    if (reassign && !deleteStationConfirm.targetStationId) {
      setDeleteStationError("Elegí un puesto destino para reasignar los turnos.");
      return;
    }

    setDeletingStation(true);
    setDeleteStationError(null);
    try {
      const { data, error } = await supabase.rpc("delete_station", {
        p_station_id: deleteStationConfirm.station.id,
        p_confirm_delete_appointments: !reassign,
        p_reassign_to_station_id: reassign
          ? deleteStationConfirm.targetStationId
          : null,
      });
      if (error) {
        throw new Error(
          error.message?.includes("delete_station") || error.message?.includes("function")
            ? "No se pudo eliminar. ¿Reaplicaste la migración 20261203c_delete_station?"
            : error.message || "No se pudo eliminar el puesto."
        );
      }
      if (!data?.ok) {
        if (data?.error === "last_station") {
          throw new Error("Debe quedar al menos 1 puesto en el local.");
        }
        if (data?.error === "not_found") {
          throw new Error("Ese puesto ya no existe.");
        }
        if (data?.error === "invalid_target" || data?.error === "same_station") {
          throw new Error("El puesto destino no es válido.");
        }
        if (data?.error === "overlaps") {
          throw new Error(
            `No se puede reasignar: ${data.overlap_count} turno${
              data.overlap_count === 1 ? "" : "s"
            } se solapa(n) con el puesto destino. Elegí otro puesto o borrá los turnos.`
          );
        }
        throw new Error("No se pudo eliminar el puesto.");
      }

      const deletedId = deleteStationConfirm.station.id;
      setStations((prev) => prev.filter((s) => s.id !== deletedId));
      setSchedules((prev) =>
        prev.filter((s) => s.station_id !== deletedId)
      );
      setDeleteStationConfirm(null);
      setDeleteStationError(null);
    } catch (err) {
      setDeleteStationError(err.message || "No se pudo eliminar el puesto.");
    } finally {
      setDeletingStation(false);
    }
  }

  async function handleAddService(e) {
    e.preventDefault();
    if (!tenant || !newServiceName.trim()) return;

    setAddingService(true);
    setErrorMsg(null);

    const parsedDeposit =
      newServiceDepositMode === "false"
        ? 0
        : Math.max(0, Number(newServiceDepositAmount) || 0);

    const { data, error } = await supabase
      .from("services")
      .insert([
        {
          tenant_id: tenant.id,
          name: newServiceName.trim(),
          duration_minutes: Number(newServiceDuration) || 30,
          price: Number(newServicePrice) || 0,
          require_deposit: depositBoolFromMode(newServiceDepositMode),
          deposit_amount: parsedDeposit,
          is_active: true,
        },
      ])
      .select()
      .single();

    setAddingService(false);

    if (error) {
      setErrorMsg("No se pudo crear el servicio.");
      return;
    }

    setServices((prev) => [...prev, data]);
    setNewServiceName("");
    setNewServiceDuration(30);
    setNewServicePrice("");
    setNewServiceDepositMode("inherit");
    setNewServiceDepositAmount("");
  }

  function startEditingService(service) {
    setEditingServiceId(service.id);
    setEditServiceForm({
      name: service.name,
      duration_minutes: service.duration_minutes,
      price: service.price,
      deposit_mode: depositModeFromBool(service.require_deposit),
      deposit_amount: service.deposit_amount ? String(service.deposit_amount) : "",
    });
  }

  async function handleSaveServiceEdit(serviceId) {
    if (!editServiceForm.name.trim()) return;
    setErrorMsg(null);

    const parsedDeposit =
      editServiceForm.deposit_mode === "false"
        ? 0
        : Math.max(0, Number(editServiceForm.deposit_amount) || 0);

    const { data, error } = await supabase
      .from("services")
      .update({
        name: editServiceForm.name.trim(),
        duration_minutes: Number(editServiceForm.duration_minutes) || 30,
        price: Number(editServiceForm.price) || 0,
        require_deposit: depositBoolFromMode(editServiceForm.deposit_mode),
        deposit_amount: parsedDeposit,
      })
      .eq("id", serviceId)
      .select()
      .single();

    if (error) {
      setErrorMsg("No se pudo actualizar el servicio.");
      return;
    }

    setServices((prev) => prev.map((s) => (s.id === serviceId ? data : s)));
    setEditingServiceId(null);
  }

  async function handleToggleService(service) {
    const activeCount = services.filter((s) => s.is_active).length;
    if (service.is_active && activeCount <= 1) {
      setErrorMsg("Debe quedar al menos 1 servicio activo.");
      return;
    }

    setErrorMsg(null);
    const nextState = !service.is_active;

    const { error } = await supabase
      .from("services")
      .update({ is_active: nextState })
      .eq("id", service.id);

    if (error) {
      setErrorMsg("No se pudo cambiar el estado del servicio.");
      return;
    }

    setServices((prev) =>
      prev.map((s) => (s.id === service.id ? { ...s, is_active: nextState } : s))
    );
  }

  async function handleCreateScheduleBlock(payload) {
    if (!tenant) return;
    setSavingBlocks(true);
    setErrorMsg(null);
    try {
      const { data, error } = await supabase
        .from("schedule_blocks")
        .insert({
          tenant_id: tenant.id,
          title: payload.title,
          start_date: payload.start_date,
          end_date: payload.end_date,
          start_time: payload.start_time,
          end_time: payload.end_time,
          station_id: payload.station_id,
        })
        .select(
          "id, tenant_id, station_id, start_date, end_date, start_time, end_time, title, created_at"
        )
        .single();
      if (error) {
        throw new Error(
          "No se pudo crear el bloqueo. ¿Aplicaste la migración de feriados?"
        );
      }
      setScheduleBlocks((prev) =>
        [...prev, data].sort((a, b) => a.start_date.localeCompare(b.start_date))
      );
      toast.success("Bloqueo agregado.");
    } finally {
      setSavingBlocks(false);
    }
  }

  async function handleDeleteScheduleBlock(id) {
    if (!tenant) return;
    const { error } = await supabase
      .from("schedule_blocks")
      .delete()
      .eq("id", id)
      .eq("tenant_id", tenant.id);
    if (error) throw new Error("No se pudo eliminar el bloqueo.");
    setScheduleBlocks((prev) => prev.filter((b) => b.id !== id));
    toast.success("Bloqueo eliminado.");
  }

  async function handleSaveSchedules(targetStationId, activeBlocks) {
    if (!tenant) return;
    setSavingSchedules(true);
    setErrorMsg(null);

    try {
      let deleteQuery = supabase
        .from("schedules")
        .delete()
        .eq("tenant_id", tenant.id);

      deleteQuery =
        targetStationId === "general"
          ? deleteQuery.is("station_id", null)
          : deleteQuery.eq("station_id", targetStationId);

      const { error: delErr } = await deleteQuery;
      if (delErr) throw new Error("No se pudieron limpiar los horarios anteriores.");

      let inserted = [];
      if (activeBlocks.length > 0) {
        const rowsToInsert = activeBlocks.map((b) => ({
          ...b,
          tenant_id: tenant.id,
        }));
        const { data, error: insErr } = await supabase
          .from("schedules")
          .insert(rowsToInsert)
          .select();
        if (insErr) throw new Error("No se pudieron guardar los nuevos horarios.");
        inserted = data ?? [];
      }

      setSchedules((prev) => {
        const remaining = prev.filter((s) =>
          targetStationId === "general" ? s.station_id !== null : s.station_id !== targetStationId
        );
        return [...remaining, ...inserted];
      });
    } catch (err) {
      setErrorMsg(err.message);
    } finally {
      setSavingSchedules(false);
    }
  }

  function renderServiceDepositLabel(service) {
    const mode = depositModeFromBool(service.require_deposit);
    const svcAmount = Number(service.deposit_amount ?? 0);
    const baseAmount = Number(defaultDepositAmount ?? 0);

    if (mode === "false") {
      return "Sin seña";
    }

    if (mode === "true") {
      const effective = svcAmount > 0 ? svcAmount : baseAmount;
      return effective > 0
        ? `Seña: $${effective.toLocaleString("es-AR")}`
        : "Requiere seña (definir monto)";
    }

    if (!requireDeposit) {
      return "Hereda (sin seña)";
    }

    const effective = svcAmount > 0 ? svcAmount : baseAmount;
    return effective > 0
      ? `Seña heredada: $${effective.toLocaleString("es-AR")}`
      : "Hereda (sin monto)";
  }

  if (loading) {
    return (
      <div
        className="min-h-screen bg-bg text-muted flex flex-col items-center justify-center gap-3 text-sm"
        role="status"
        aria-label="Cargando configuración"
      >
        <Spinner className="h-6 w-6 text-accent" />
        Cargando configuración...
      </div>
    );
  }

  return (
    <div className="safe-bottom min-h-screen bg-bg pb-14 text-fg">
      <header className="safe-top sticky top-0 z-20 border-b border-white/10 bg-ink text-cream shadow-panel">
        <div className="mx-auto flex max-w-4xl flex-col gap-3 px-4 py-3.5 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex min-w-0 items-center gap-3">
            <Link
              to="/admin"
              aria-label="Volver al panel"
              className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-cream/15 bg-white/5 text-cream/80 transition hover:bg-white/10 hover:text-cream"
            >
              <ArrowLeft className="h-4 w-4" />
            </Link>
            <div className="min-w-0">
              <h1 className="truncate text-base font-semibold text-cream">Configuración</h1>
              <p className="truncate text-xs text-cream/65">
                Puestos, servicios, señas y reservas
              </p>
            </div>
          </div>

          {tenant && (
            <span
              className={`self-start rounded-full border border-cream/20 bg-white/5 px-2.5 py-1 text-[11px] font-semibold uppercase tracking-wide text-cream/90 sm:self-auto ${
                subscriptionActive ? "" : "border-warn/40 text-warn"
              }`}
            >
              {tenant.subscription_plan || "—"} · {tenant.subscription_status || "—"}
            </span>
          )}
        </div>

        <nav
          className="no-scrollbar mx-auto flex max-w-4xl gap-1.5 overflow-x-auto px-4 pb-3"
          aria-label="Secciones de configuración"
        >
          {TABS.map(({ id, label, icon: Icon }) => (
            <button
              key={id}
              type="button"
              onClick={() => selectTab(id)}
              className={`inline-flex min-h-10 shrink-0 items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-semibold transition ${
                tab === id
                  ? "bg-cream text-fg"
                  : "border border-cream/15 bg-white/5 text-cream/75 hover:bg-white/10 hover:text-cream"
              }`}
            >
              <Icon className="h-3.5 w-3.5" />
              {label}
            </button>
          ))}
        </nav>
      </header>

      <main className="mx-auto max-w-4xl space-y-6 px-3 pt-5 sm:px-4 sm:pt-6">
        {errorMsg && (
          <div className="rounded-xl border border-line bg-bad-soft p-3.5 text-xs text-bad">
            {errorMsg}
          </div>
        )}

        {!subscriptionActive && tenant && (
          <div className="rounded-xl border border-line bg-warn-soft p-3.5 text-xs text-warn">
            Tu suscripción no está activa. La página pública de reservas permanece oculta hasta que
            regularices el plan.
          </div>
        )}

        {tab === "comercio" && (
          <section className="space-y-4 rounded-2xl border border-line bg-surface p-4 sm:p-5">
            <div className="flex items-center gap-2 text-fg">
              <Store className="h-4 w-4 shrink-0 text-accent-text" />
              <h2 className="text-sm font-semibold">Datos generales, reservas y señas</h2>
            </div>

            <form onSubmit={handleSaveTenant} className="space-y-4">
              <div className="grid gap-3 sm:grid-cols-2">
                <div>
                  <label htmlFor="settings-business-name" className="mb-1 block text-xs text-muted">
                    Nombre comercial
                  </label>
                  <input
                    id="settings-business-name"
                    type="text"
                    required
                    value={businessName}
                    onChange={(e) => setBusinessName(e.target.value)}
                    className={INPUT_CLASS}
                  />
                </div>

                <div>
                  <label htmlFor="settings-slug" className="mb-1 block text-xs text-muted">
                    Enlace público (slug)
                  </label>
                  <div className="flex items-center rounded-xl border border-line bg-bg px-3 py-2 text-sm">
                    <span className="text-muted select-none">/</span>
                    <input
                      id="settings-slug"
                      type="text"
                      required
                      value={slug}
                      onChange={(e) => setSlug(e.target.value)}
                      className="w-full bg-transparent text-fg focus:outline-none"
                    />
                  </div>
                </div>
              </div>

              <div>
                <label htmlFor="settings-phone" className="mb-1 block text-xs text-muted">
                  WhatsApp del negocio
                </label>
                <input
                  id="settings-phone"
                  type="tel"
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                  className={INPUT_CLASS}
                  placeholder="Ej. 261 555 1234"
                />
              </div>

              <div>
                <label htmlFor="settings-address" className="mb-1 block text-xs text-muted">
                  Dirección (calle y número)
                </label>
                <AddressAutocomplete
                  address={address}
                  onAddressChange={(value) => {
                    setAddress(value);
                    setLat(null);
                    setLng(null);
                  }}
                  onPlaceSelect={(place) => {
                    setAddress(place.address || place.label || "");
                    if (place.city) setCity(place.city);
                    if (place.province) setProvince(place.province);
                    setLat(place.lat);
                    setLng(place.lng);
                  }}
                  hasCoords={lat != null && lng != null}
                  onClearCoords={() => {
                    setLat(null);
                    setLng(null);
                  }}
                  inputClassName={INPUT_CLASS}
                />
              </div>

              <div className="grid gap-3 sm:grid-cols-2">
                <div>
                  <label htmlFor="settings-province" className="mb-1 block text-xs text-muted">
                    Provincia
                  </label>
                  <select
                    id="settings-province"
                    value={province}
                    onChange={(e) => setProvince(e.target.value)}
                    className={INPUT_CLASS}
                  >
                    <option value="">Elegir provincia…</option>
                    {AR_PROVINCES.map((p) => (
                      <option key={p} value={p}>
                        {p}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label htmlFor="settings-city" className="mb-1 block text-xs text-muted">
                    Ciudad / localidad
                  </label>
                  <input
                    id="settings-city"
                    type="text"
                    value={city}
                    onChange={(e) => setCity(e.target.value)}
                    className={INPUT_CLASS}
                    placeholder="Ej. Godoy Cruz"
                  />
                </div>
              </div>
              <p className="-mt-2 text-[11px] text-muted">
                Elegí una sugerencia para aparecer en “cerca de mí”. Provincia y ciudad también
                filtran el directorio por zona.
              </p>

              <div>
                <label htmlFor="settings-logo" className="mb-1 block text-xs text-muted">
                  URL del logo (opcional)
                </label>
                <input
                  id="settings-logo"
                  type="url"
                  value={logoUrl}
                  onChange={(e) => setLogoUrl(e.target.value)}
                  className={INPUT_CLASS}
                  placeholder="https://…"
                />
              </div>

              <div>
                <label htmlFor="settings-notify-email" className="mb-1 block text-xs text-muted">
                  Email de notificaciones del local
                </label>
                <input
                  id="settings-notify-email"
                  type="email"
                  value={notifyEmail}
                  onChange={(e) => setNotifyEmail(e.target.value)}
                  className={INPUT_CLASS}
                  placeholder="dueño@comercio.com"
                />
                <p className="mt-1 text-[11px] text-muted">
                  Recibís copia de confirmaciones/recordatorios y aviso cuando un cliente cancela o reprograma.
                </p>
              </div>

              <div className="grid gap-3 sm:grid-cols-2">
                <div>
                  <label htmlFor="settings-timezone" className="mb-1 block text-xs text-muted">
                    Zona horaria
                  </label>
                  <select
                    id="settings-timezone"
                    value={timezone}
                    onChange={(e) => setTimezone(e.target.value)}
                    className={INPUT_CLASS}
                  >
                    {TIMEZONE_OPTIONS.map((tz) => (
                      <option key={tz} value={tz}>
                        {tz.replace(/_/g, " ")}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label htmlFor="settings-booking-window" className="mb-1 block text-xs text-muted">
                    Ventana de reservas (días)
                  </label>
                  <input
                    id="settings-booking-window"
                    type="number"
                    min={7}
                    max={60}
                    value={bookingWindowDays}
                    onChange={(e) => setBookingWindowDays(e.target.value)}
                    className={INPUT_CLASS}
                  />
                  <p className="mt-1 text-[11px] text-muted">Entre 7 y 60 días hacia adelante.</p>
                </div>
              </div>

              <div className="rounded-xl border border-line bg-bg p-3.5 space-y-3">
                <div className="flex items-center justify-between gap-4">
                  <div>
                    <p className="text-sm font-medium text-fg">Aparecer en el directorio</p>
                    <p className="text-xs text-muted">
                      Si está activo, cualquiera puede encontrarte en{" "}
                      <span className="font-semibold text-fg">/negocios</span> y pedir turno desde ahí.
                    </p>
                  </div>
                  <Switch
                    id="switch-listed-directory"
                    checked={listedInDirectory}
                    onChange={setListedInDirectory}
                  />
                </div>

                <div className={listedInDirectory ? "" : "pointer-events-none opacity-45"}>
                  <p className="text-xs font-semibold text-fg">Rubros (podés elegir varios)</p>
                  <p className="mt-0.5 text-[11px] text-muted">
                    Sirven para que el cliente filtre al buscarte.
                  </p>
                  <div className="mt-2.5 flex flex-wrap gap-2">
                    {BUSINESS_CATEGORIES.map((cat) => {
                      const active = categories.includes(cat.id);
                      return (
                        <button
                          key={cat.id}
                          type="button"
                          aria-pressed={active}
                          onClick={() =>
                            setCategories((prev) =>
                              prev.includes(cat.id)
                                ? prev.filter((id) => id !== cat.id)
                                : [...prev, cat.id]
                            )
                          }
                          className={`inline-flex min-h-9 items-center rounded-xl border px-3 text-[11px] font-bold transition ${
                            active
                              ? "border-fg bg-fg text-white"
                              : "border-line bg-surface text-muted hover:border-accent/40 hover:text-fg"
                          }`}
                        >
                          {cat.label}
                        </button>
                      );
                    })}
                  </div>
                </div>
              </div>

              <div className="flex items-center justify-between gap-4 rounded-xl border border-line bg-bg p-3.5">
                <div>
                  <p className="text-sm font-medium text-fg">Permitir elegir profesional o estación</p>
                  <p className="text-xs text-muted">
                    Si está desactivado, el sistema asigna automáticamente el primer puesto libre en
                    el horario elegido.
                  </p>
                </div>
                <Switch
                  id="switch-station-choice"
                  checked={allowStationChoice}
                  onChange={setAllowStationChoice}
                />
              </div>

              <div className="rounded-xl border border-line bg-bg p-3.5 space-y-3">
                <div className="flex items-start justify-between gap-4">
                  <div className="min-w-0">
                    <p className="text-sm font-medium text-fg">Mercado Pago</p>
                    <p className="text-xs text-muted">
                      Conectá tu cuenta para que las señas se acrediten directamente ahí.
                    </p>
                    <p className="mt-1.5 text-[11px] leading-snug text-muted">
                      Mercado Pago cobra una comisión por cada cobro. El porcentaje depende de tu
                      provincia, el medio que elija el cliente y el plazo de acreditación; por eso
                      no lo fijamos acá.
                    </p>
                    <a
                      href="https://www.mercadopago.com.ar/costs-section"
                      target="_blank"
                      rel="noopener noreferrer"
                      className="mt-1.5 inline-flex items-center gap-1 text-[11px] font-bold text-accent-text hover:underline"
                    >
                      Ver comisiones en Mercado Pago
                      <ExternalLink className="h-3 w-3" aria-hidden />
                    </a>
                  </div>
                  <CreditCard className="mt-0.5 h-4 w-4 shrink-0 text-accent-text" aria-hidden />
                </div>

                {mpConnected ? (
                  <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-ok/25 bg-ok/10 px-3 py-2.5">
                    <div className="min-w-0">
                      <p className="text-sm font-semibold text-fg">Conectado</p>
                      <p className="truncate text-xs text-muted">
                        {tenant.mp_nickname
                          ? `@${tenant.mp_nickname}`
                          : tenant.mp_collector_id
                            ? `Cuenta ${tenant.mp_collector_id}`
                            : "Cuenta vinculada"}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => setMpDisconnectConfirm(true)}
                      disabled={mpDisconnecting}
                      className="inline-flex min-h-10 items-center gap-1.5 rounded-xl border border-line bg-surface px-3 text-xs font-bold text-fg hover:border-bad/40 hover:text-bad disabled:opacity-50"
                    >
                      <Unplug className="h-3.5 w-3.5" aria-hidden />
                      Desconectar
                    </button>
                  </div>
                ) : (
                  <div className="space-y-2">
                    <button
                      type="button"
                      onClick={handleConnectMp}
                      disabled={mpConnecting}
                      className={`${PRIMARY_BTN} w-full sm:w-auto`}
                    >
                      <CreditCard className="h-4 w-4" aria-hidden />
                      {mpConnecting ? "Redirigiendo…" : "Conectar Mercado Pago"}
                    </button>
                    {requireDeposit && !aliasTransferEnabled && (
                      <p className="text-xs text-bad">
                        Tenés la seña activada pero aún no conectaste Mercado Pago ni habilitaste
                        transferencia por alias. Los clientes no van a poder pagar hasta que
                        configures al menos un medio.
                      </p>
                    )}
                    {requireDeposit && aliasTransferEnabled && (
                      <p className="text-xs text-muted">
                        Sin Mercado Pago, los clientes solo podrán señar por transferencia al
                        alias.
                      </p>
                    )}
                  </div>
                )}
              </div>

              <div className="rounded-xl border border-line bg-bg p-3.5 space-y-3">
                <div className="flex items-center justify-between gap-4">
                  <div>
                    <p className="text-sm font-medium text-fg">Transferencia por alias</p>
                    <p className="text-xs text-muted">
                      El cliente ve el alias, transfiere y avisa. Vos confirmás la seña a mano.
                    </p>
                  </div>
                  <Switch
                    id="switch-alias-transfer"
                    checked={aliasTransferEnabled}
                    onChange={setAliasTransferEnabled}
                  />
                </div>

                {aliasTransferEnabled && (
                  <div className="grid gap-3 sm:grid-cols-2">
                    <div className="space-y-1 sm:col-span-2">
                      <label htmlFor="settings-transfer-alias" className="block text-xs text-muted">
                        Alias / CBU / CVU
                      </label>
                      <input
                        id="settings-transfer-alias"
                        type="text"
                        maxLength={60}
                        placeholder="Ej. mi.negocio.mp"
                        value={transferAlias}
                        onChange={(e) => setTransferAlias(e.target.value)}
                        className={INPUT_CLASS}
                        required
                      />
                    </div>
                    <div className="space-y-1">
                      <label htmlFor="settings-transfer-holder" className="block text-xs text-muted">
                        Titular de la cuenta
                      </label>
                      <input
                        id="settings-transfer-holder"
                        type="text"
                        maxLength={120}
                        placeholder="Nombre y apellido"
                        value={transferHolderName}
                        onChange={(e) => setTransferHolderName(e.target.value)}
                        className={INPUT_CLASS}
                      />
                    </div>
                    <div className="space-y-1">
                      <label htmlFor="settings-transfer-cuit" className="block text-xs text-muted">
                        CUIT / CUIL (opcional)
                      </label>
                      <input
                        id="settings-transfer-cuit"
                        type="text"
                        maxLength={20}
                        placeholder="20-12345678-9"
                        value={transferCuit}
                        onChange={(e) => setTransferCuit(e.target.value)}
                        className={INPUT_CLASS}
                      />
                    </div>
                    <div className="space-y-1 sm:col-span-2">
                      <label htmlFor="settings-transfer-notes" className="block text-xs text-muted">
                        Indicaciones para el cliente (opcional)
                      </label>
                      <textarea
                        id="settings-transfer-notes"
                        rows={2}
                        maxLength={300}
                        placeholder="Ej. En el concepto poné tu nombre y el día del turno"
                        value={transferNotes}
                        onChange={(e) => setTransferNotes(e.target.value)}
                        className={`${INPUT_CLASS} resize-none`}
                      />
                    </div>
                  </div>
                )}
              </div>

              <div className="rounded-xl border border-line bg-bg p-3.5 space-y-3">
                <div className="flex items-center justify-between gap-4">
                  <div>
                    <p className="text-sm font-medium text-fg">Pedir seña para confirmar turnos</p>
                    <p className="text-xs text-muted">
                      Define la regla general del local. Cada servicio puede heredarla, cambiar el
                      monto o quedar sin seña. El cliente puede pagar con Mercado Pago y/o
                      transferencia al alias, según lo que habilites arriba.
                    </p>
                  </div>
                  <Switch
                    id="switch-require-deposit"
                    checked={requireDeposit}
                    onChange={setRequireDeposit}
                  />
                </div>

                {requireDeposit && (
                  <div className="max-w-xs space-y-1 pt-1">
                    <label htmlFor="settings-default-deposit" className="block text-xs text-muted">
                      Monto de seña por defecto ($)
                    </label>
                    <input
                      id="settings-default-deposit"
                      type="number"
                      min="0"
                      step="1"
                      placeholder="Ej. 5000"
                      value={defaultDepositAmount}
                      onChange={(e) => setDefaultDepositAmount(e.target.value)}
                      className={INPUT_CLASS}
                    />
                  </div>
                )}

                {requireDeposit && !mpConnected && !aliasTransferEnabled && (
                  <p className="text-xs text-bad">
                    Activá Mercado Pago y/o transferencia por alias para que los clientes puedan
                    señar.
                  </p>
                )}
              </div>

              <div className="flex items-center justify-end gap-3">
                {tenantSavedMsg && (
                  <span className="inline-flex items-center gap-1 text-xs text-ok">
                    <Check className="h-3.5 w-3.5" />
                    Cambios guardados
                  </span>
                )}
                <button type="submit" disabled={savingTenant} className={`${PRIMARY_BTN} text-xs py-2`}>
                  <Save className="h-3.5 w-3.5" />
                  {savingTenant ? "Guardando..." : "Guardar cambios"}
                </button>
              </div>
            </form>
          </section>
        )}

        {tab === "cliente" && (
          <ClientSettingsPanel
            tenant={tenant}
            fields={clientFields}
            setFields={setClientFields}
            askClientEmail={askClientEmail}
            setAskClientEmail={setAskClientEmail}
            requireClientEmail={requireClientEmail}
            setRequireClientEmail={setRequireClientEmail}
            askClientPhone={askClientPhone}
            setAskClientPhone={setAskClientPhone}
            requireClientPhone={requireClientPhone}
            setRequireClientPhone={setRequireClientPhone}
            onSaveContactFlags={handleSaveContactFlags}
            savingContact={savingContactFlags}
            contactSaved={contactFlagsSaved}
            setErrorMsg={setErrorMsg}
          />
        )}

        {tab === "puestos" && (
          <section className="space-y-4 rounded-2xl border border-line bg-surface p-4 sm:p-5">
            <div className="flex items-center justify-between gap-2">
              <div className="flex min-w-0 items-center gap-2 text-fg">
                <Users className="h-4 w-4 shrink-0 text-accent-text" />
                <h2 className="truncate text-sm font-semibold">Puestos / Profesionales</h2>
              </div>
              <span className="shrink-0 text-xs text-muted">
                {stations.filter((s) => s.is_active).length} activa(s)
              </span>
            </div>

            <form onSubmit={handleAddStation} className="flex flex-col gap-2 sm:flex-row">
              <input
                id="new-station-name"
                type="text"
                placeholder="Ej. Sillón 2 - Matías"
                value={newStationName}
                onChange={(e) => setNewStationName(e.target.value)}
                className={`${INPUT_CLASS} flex-1`}
                aria-label="Nombre del nuevo puesto"
              />
              <button
                type="submit"
                disabled={addingStation || !newStationName.trim()}
                className={`${PRIMARY_BTN} min-h-11 w-full shrink-0 text-xs sm:w-auto sm:py-2`}
              >
                <Plus className="h-4 w-4" />
                Agregar
              </button>
            </form>

            <div className="divide-y divide-line rounded-xl border border-line bg-bg">
              {stations.map((station) => {
                const isEditing = editingStationId === station.id;
                const isSaving = savingStationId === station.id;

                return (
                  <div
                    key={station.id}
                    className="flex flex-col gap-3 px-3 py-3.5 sm:flex-row sm:flex-wrap sm:items-center sm:justify-between sm:gap-2 sm:px-4 sm:py-3"
                  >
                    {isEditing ? (
                      <div className="flex w-full flex-1 items-center gap-2">
                        <input
                          type="text"
                          value={editStationName}
                          disabled={isSaving}
                          autoFocus
                          onChange={(e) => setEditStationName(e.target.value)}
                          onKeyDown={(e) => {
                            if (e.key === "Enter") {
                              e.preventDefault();
                              handleSaveStationEdit(station.id);
                            }
                            if (e.key === "Escape") {
                              cancelEditingStation();
                            }
                          }}
                          className="min-h-10 min-w-0 flex-1 rounded-lg border border-line bg-surface px-3 py-2 text-sm text-fg focus:border-accent focus:outline-none focus:ring-2 focus:ring-accent/15"
                        />
                        <button
                          type="button"
                          disabled={isSaving}
                          onClick={() => handleSaveStationEdit(station.id)}
                          className="inline-flex h-10 w-10 items-center justify-center rounded-lg bg-ok text-accent-fg disabled:opacity-50"
                          title="Guardar nombre"
                        >
                          <Check className="h-4 w-4" />
                        </button>
                        <button
                          type="button"
                          disabled={isSaving}
                          onClick={cancelEditingStation}
                          className="inline-flex h-10 w-10 items-center justify-center rounded-lg border border-line text-muted hover:text-fg disabled:opacity-50"
                          title="Cancelar"
                        >
                          <X className="h-4 w-4" />
                        </button>
                      </div>
                    ) : (
                      <>
                        <div className="flex min-w-0 items-center gap-2.5">
                          <span
                            className={`h-2 w-2 shrink-0 rounded-full ${
                              station.is_active ? "bg-ok" : "bg-muted"
                            }`}
                          />
                          <span
                            className={`truncate text-sm font-medium ${
                              station.is_active ? "text-fg" : "text-muted line-through"
                            }`}
                          >
                            {station.name}
                          </span>
                        </div>

                        <div className="grid grid-cols-[auto_1fr_auto] gap-2 sm:flex sm:items-center">
                          <button
                            type="button"
                            onClick={() => startEditingStation(station)}
                            className="inline-flex h-10 w-10 items-center justify-center rounded-lg border border-line text-muted transition hover:border-accent hover:text-accent-text"
                            title="Editar puesto"
                          >
                            <Edit2 className="h-3.5 w-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => handleToggleStation(station)}
                            className={`inline-flex min-h-10 items-center justify-center gap-1.5 rounded-lg border px-3 py-2 text-xs font-medium transition ${
                              station.is_active
                                ? "border-line text-muted hover:border-bad hover:text-bad"
                                : "border-line bg-ok-soft text-ok"
                            }`}
                          >
                            <Power className="h-3.5 w-3.5" />
                            {station.is_active ? "Desactivar" : "Activar"}
                          </button>
                          <button
                            type="button"
                            onClick={() => requestDeleteStation(station)}
                            disabled={stations.length <= 1}
                            className="inline-flex h-10 w-10 items-center justify-center rounded-lg border border-line text-muted transition hover:border-bad hover:text-bad disabled:cursor-not-allowed disabled:opacity-40"
                            title={
                              stations.length <= 1
                                ? "Debe quedar al menos 1 puesto"
                                : "Eliminar puesto"
                            }
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      </>
                    )}
                  </div>
                );
              })}
            </div>
          </section>
        )}

        {tab === "servicios" && (
          <section className="space-y-4 rounded-2xl border border-line bg-surface p-4 sm:p-5">
            <div className="flex items-center gap-2 text-fg">
              <Scissors className="h-4 w-4 text-accent-text" />
              <h2 className="text-sm font-semibold">Servicios, precios y señas</h2>
            </div>

            <form onSubmit={handleAddService} className="space-y-2.5">
              <div className="grid gap-2 sm:grid-cols-[1fr_110px_120px]">
                <input
                  type="text"
                  placeholder="Nombre (ej. Corte clásico)"
                  value={newServiceName}
                  onChange={(e) => setNewServiceName(e.target.value)}
                  className={INPUT_CLASS}
                />
                <select
                  value={newServiceDuration}
                  onChange={(e) => setNewServiceDuration(Number(e.target.value))}
                  className={INPUT_CLASS}
                >
                  {[15, 30, 45, 60, 75, 90, 120].map((min) => (
                    <option key={min} value={min}>
                      {min} min
                    </option>
                  ))}
                </select>
                <input
                  type="number"
                  min="0"
                  step="100"
                  placeholder="Precio ($)"
                  value={newServicePrice}
                  onChange={(e) => setNewServicePrice(e.target.value)}
                  className={INPUT_CLASS}
                />
              </div>

              <div className="grid gap-2 sm:grid-cols-[1fr_160px_auto]">
                <select
                  value={newServiceDepositMode}
                  onChange={(e) => setNewServiceDepositMode(e.target.value)}
                  className={INPUT_CLASS}
                >
                  <option value="inherit">Seña: Heredar del comercio</option>
                  <option value="true">Seña: Exigir en este servicio</option>
                  <option value="false">Seña: No pedir en este servicio</option>
                </select>

                <input
                  type="number"
                  min="0"
                  step="1"
                  disabled={newServiceDepositMode === "false"}
                  placeholder="Monto seña ($)"
                  value={newServiceDepositAmount}
                  onChange={(e) => setNewServiceDepositAmount(e.target.value)}
                  className={`${INPUT_CLASS} disabled:opacity-50`}
                />

                <button
                  type="submit"
                  disabled={addingService || !newServiceName.trim()}
                  className={`${PRIMARY_BTN} min-h-11 w-full text-xs sm:w-auto sm:py-2`}
                >
                  <Plus className="h-4 w-4" />
                  Agregar
                </button>
              </div>
            </form>

            <div className="divide-y divide-line rounded-xl border border-line bg-bg">
              {services.map((service) => {
                const isEditing = editingServiceId === service.id;

                return (
                  <div key={service.id} className="px-3 py-3.5 sm:px-4 sm:py-3">
                    {isEditing ? (
                      <div className="space-y-2">
                        <div className="grid items-center gap-2 sm:grid-cols-[1fr_110px_120px]">
                          <input
                            type="text"
                            value={editServiceForm.name}
                            onChange={(e) =>
                              setEditServiceForm((f) => ({ ...f, name: e.target.value }))
                            }
                            className="min-h-10 rounded-lg border border-line bg-surface px-3 py-2 text-sm text-fg focus:border-accent focus:outline-none focus:ring-2 focus:ring-accent/15"
                          />
                          <select
                            value={editServiceForm.duration_minutes}
                            onChange={(e) =>
                              setEditServiceForm((f) => ({
                                ...f,
                                duration_minutes: Number(e.target.value),
                              }))
                            }
                            className="min-h-10 rounded-lg border border-line bg-surface px-2.5 py-2 text-sm text-fg focus:border-accent focus:outline-none"
                          >
                            {[15, 30, 45, 60, 75, 90, 120].map((min) => (
                              <option key={min} value={min}>
                                {min} min
                              </option>
                            ))}
                          </select>
                          <input
                            type="number"
                            min="0"
                            value={editServiceForm.price}
                            onChange={(e) =>
                              setEditServiceForm((f) => ({ ...f, price: e.target.value }))
                            }
                            className="min-h-10 rounded-lg border border-line bg-surface px-3 py-2 text-sm text-fg focus:border-accent focus:outline-none"
                          />
                        </div>

                        <div className="grid items-center gap-2 sm:grid-cols-[1fr_160px_auto]">
                          <select
                            value={editServiceForm.deposit_mode}
                            onChange={(e) =>
                              setEditServiceForm((f) => ({
                                ...f,
                                deposit_mode: e.target.value,
                              }))
                            }
                            className="min-h-10 rounded-lg border border-line bg-surface px-2.5 py-2 text-sm text-fg"
                          >
                            <option value="inherit">Seña: Heredar del comercio</option>
                            <option value="true">Seña: Exigir en este servicio</option>
                            <option value="false">Seña: No pedir en este servicio</option>
                          </select>

                          <input
                            type="number"
                            min="0"
                            step="1"
                            disabled={editServiceForm.deposit_mode === "false"}
                            placeholder="Monto seña ($)"
                            value={editServiceForm.deposit_amount}
                            onChange={(e) =>
                              setEditServiceForm((f) => ({
                                ...f,
                                deposit_amount: e.target.value,
                              }))
                            }
                            className="min-h-10 rounded-lg border border-line bg-surface px-3 py-2 text-sm text-fg placeholder:text-muted/70 disabled:opacity-50"
                          />

                          <div className="flex items-center justify-stretch gap-2 sm:justify-end">
                            <button
                              type="button"
                              onClick={() => handleSaveServiceEdit(service.id)}
                              className="inline-flex h-10 flex-1 items-center justify-center rounded-lg bg-ok text-accent-fg sm:w-10 sm:flex-none"
                              title="Guardar"
                            >
                              <Check className="h-4 w-4" />
                            </button>
                            <button
                              type="button"
                              onClick={() => setEditingServiceId(null)}
                              className="inline-flex h-10 flex-1 items-center justify-center rounded-lg border border-line text-muted hover:text-fg sm:w-10 sm:flex-none"
                              title="Cancelar"
                            >
                              <X className="h-4 w-4" />
                            </button>
                          </div>
                        </div>
                      </div>
                    ) : (
                      <div className="flex flex-col gap-3 sm:flex-row sm:flex-wrap sm:items-center sm:justify-between sm:gap-2">
                        <div className="min-w-0">
                          <p
                            className={`truncate text-sm font-medium ${
                              service.is_active ? "text-fg" : "text-muted line-through"
                            }`}
                          >
                            {service.name}
                          </p>
                          <p className="text-xs text-muted">
                            {service.duration_minutes} min • $
                            {Number(service.price).toLocaleString("es-AR")} •{" "}
                            <span className="text-accent-text">
                              {renderServiceDepositLabel(service)}
                            </span>
                          </p>
                        </div>

                        <div className="grid grid-cols-[auto_1fr] gap-2 sm:flex sm:items-center">
                          <button
                            type="button"
                            onClick={() => startEditingService(service)}
                            className="inline-flex h-10 w-10 items-center justify-center rounded-lg border border-line text-muted transition hover:border-accent hover:text-accent-text"
                            title="Editar servicio"
                          >
                            <Edit2 className="h-3.5 w-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => handleToggleService(service)}
                            className={`inline-flex min-h-10 items-center justify-center gap-1.5 rounded-lg border px-3 py-2 text-xs font-medium transition ${
                              service.is_active
                                ? "border-line text-muted hover:border-bad hover:text-bad"
                                : "border-line bg-ok-soft text-ok"
                            }`}
                          >
                            <Power className="h-3.5 w-3.5" />
                            {service.is_active ? "Desactivar" : "Activar"}
                          </button>
                        </div>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </section>
        )}

        {tab === "horarios" && (
          <>
            <ScheduleEditor
              stations={stations}
              schedules={schedules}
              onSaveSchedules={handleSaveSchedules}
              saving={savingSchedules}
            />
            <ScheduleBlocksEditor
              stations={stations.filter((s) => s.is_active !== false)}
              blocks={scheduleBlocks}
              timeZone={timezone}
              saving={savingBlocks}
              onCreate={handleCreateScheduleBlock}
              onDelete={handleDeleteScheduleBlock}
            />
          </>
        )}
      </main>

      <ConfirmDialog
        open={Boolean(deleteStationConfirm)}
        loading={deletingStation}
        danger={
          !deleteStationConfirm?.appointmentCount ||
          deleteStationConfirm?.mode === "delete"
        }
        title={
          deleteStationConfirm
            ? `¿Eliminar «${deleteStationConfirm.station.name}»?`
            : "¿Eliminar puesto?"
        }
        description={
          deleteStationConfirm?.appointmentCount > 0
            ? `Este puesto tiene ${deleteStationConfirm.appointmentCount} turno${
                deleteStationConfirm.appointmentCount === 1 ? "" : "s"
              }. Elegí qué hacer con ellos.`
            : "No tiene turnos asociados. Se eliminará el puesto y sus horarios. Esta acción no se puede deshacer."
        }
        confirmLabel={
          deleteStationConfirm?.appointmentCount > 0
            ? deleteStationConfirm.mode === "reassign"
              ? "Reasignar y eliminar puesto"
              : "Eliminar puesto y turnos"
            : "Sí, eliminar puesto"
        }
        cancelLabel="Volver"
        onConfirm={confirmDeleteStation}
        onCancel={() => {
          if (deletingStation) return;
          setDeleteStationConfirm(null);
          setDeleteStationError(null);
        }}
      >
        {deleteStationConfirm?.appointmentCount > 0 && (
          <div className="space-y-3">
            <fieldset className="space-y-2">
              <legend className="sr-only">Destino de los turnos</legend>
              <label className="flex cursor-pointer items-start gap-2.5 rounded-xl border border-line bg-bg px-3 py-2.5 has-[:checked]:border-accent has-[:checked]:bg-accent-soft/40">
                <input
                  type="radio"
                  name="delete-station-mode"
                  className="mt-0.5"
                  checked={deleteStationConfirm.mode === "reassign"}
                  disabled={deletingStation}
                  onChange={() => {
                    setDeleteStationError(null);
                    setDeleteStationConfirm((prev) =>
                      prev ? { ...prev, mode: "reassign" } : prev
                    );
                  }}
                />
                <span className="min-w-0">
                  <span className="block text-sm font-semibold text-fg">
                    Reasignar a otro puesto
                  </span>
                  <span className="mt-0.5 block text-xs text-muted">
                    Los turnos pasan al puesto que elijas.
                  </span>
                </span>
              </label>
              <label className="flex cursor-pointer items-start gap-2.5 rounded-xl border border-line bg-bg px-3 py-2.5 has-[:checked]:border-bad/50 has-[:checked]:bg-bad-soft/30">
                <input
                  type="radio"
                  name="delete-station-mode"
                  className="mt-0.5"
                  checked={deleteStationConfirm.mode === "delete"}
                  disabled={deletingStation}
                  onChange={() => {
                    setDeleteStationError(null);
                    setDeleteStationConfirm((prev) =>
                      prev ? { ...prev, mode: "delete" } : prev
                    );
                  }}
                />
                <span className="min-w-0">
                  <span className="block text-sm font-semibold text-fg">
                    Eliminar todos los turnos
                  </span>
                  <span className="mt-0.5 block text-xs text-muted">
                    Se borran pasados y futuros. No se puede deshacer.
                  </span>
                </span>
              </label>
            </fieldset>

            {deleteStationConfirm.mode === "reassign" && (
              <div>
                <label
                  htmlFor="reassign-station"
                  className="mb-1.5 block text-xs font-semibold text-fg"
                >
                  Puesto destino
                </label>
                <select
                  id="reassign-station"
                  value={deleteStationConfirm.targetStationId}
                  disabled={deletingStation}
                  onChange={(e) => {
                    setDeleteStationError(null);
                    setDeleteStationConfirm((prev) =>
                      prev ? { ...prev, targetStationId: e.target.value } : prev
                    );
                  }}
                  className="w-full rounded-xl border border-line bg-bg px-3 py-2.5 text-sm text-fg focus:border-accent focus:outline-none focus:ring-2 focus:ring-accent/15 disabled:opacity-50"
                >
                  {stations
                    .filter((s) => s.id !== deleteStationConfirm.station.id)
                    .map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.name}
                        {!s.is_active ? " (inactivo)" : ""}
                      </option>
                    ))}
                </select>
              </div>
            )}
          </div>
        )}
        {deleteStationError && (
          <p role="alert" className="rounded-xl border border-bad/40 bg-bad-soft px-3 py-2 text-xs text-fg">
            {deleteStationError}
          </p>
        )}
      </ConfirmDialog>

      <ConfirmDialog
        open={mpDisconnectConfirm}
        loading={mpDisconnecting}
        danger
        title="¿Desconectar Mercado Pago?"
        description="Dejarás de poder cobrar señas hasta que vuelvas a conectar una cuenta."
        confirmLabel="Sí, desconectar"
        cancelLabel="Volver"
        onConfirm={handleDisconnectMp}
        onCancel={() => {
          if (mpDisconnecting) return;
          setMpDisconnectConfirm(false);
        }}
      />
    </div>
  );
}