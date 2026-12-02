# Cambios realizados

## 🔴 Seguridad y pagos (crítico)
| # | Problema encontrado | Solución |
|---|---|---|
| 1 | `useTenantBooking` pisaba `status` con `"confirmed"` después del spread del payload: los turnos con seña quedaban **confirmados sin pagar**. | La reserva se crea con la función SQL `create_public_booking`, que decide el estado en el servidor. |
| 2 | La policy `Public read active appointments` dejaba que cualquiera con la anon key leyera **nombre y teléfono de todos los clientes**. | Se elimina; el front usa `get_busy_slots` (solo horarios, sin datos personales). |
| 3 | El navegador decidía `deposit_amount`, `payment_status` y `status`: un cliente podía reservar con seña $0 o "paid". | Los calcula el servidor a partir de la configuración del comercio. |
| 4 | `schema.sql` no tenía las columnas de seña/MP ni el estado `pending_payment` (el CHECK lo rechazaba). | Migración idempotente + schema baseline unificado. |
| 5 | `mp-webhook` no validaba la firma: cualquiera podía "aprobar" un turno. | Validación HMAC de `x-signature`, consulta del pago real, verificación de monto y moneda, idempotencia. |
| 6 | Un pago tardío (reserva ya vencida) confirmaba a ciegas, pudiendo duplicar horario. | Se intenta reactivar; si el horario fue tomado se marca `refund_needed` y se avisa en el panel. |
| 7 | El banner "¡Pago acreditado!" se mostraba solo por `?payment=success` en la URL (falsificable). | Se consulta el estado real y se hace polling hasta que llega la confirmación del webhook. |
| 8 | Señas vencidas seguían bloqueando el horario en la base pero no en pantalla → errores "ocupado" inexplicables. | Liberación automática en cada reserva + `expire_pending_appointments` (pg_cron en migración 20261202). |
| 9 | CORS `*` y preferencias de MP duplicadas por doble click. | CORS restringido a `APP_URL`, idempotencia, y el checkout de MP vence junto con la reserva (15 min). |
| 10 | "Hoy" se calculaba en UTC (`toISOString`) y con la hora del dispositivo: después de las 21:00 en Argentina mostraba mañana. | Todo se calcula en la zona horaria del comercio (`tenants.timezone`). |
| 11 | `/admin` sin guard de ruta. | `ProtectedRoute` con redirección a `/login`. |

## ⚡ Rendimiento
- **Code splitting** por ruta con `React.lazy` + skeletons por tipo de ruta.
- `manualChunks` en Vite (react / router / supabase / icons).
- Disponibilidad indexada; consultas admin con `select` explícito.
- Realtime admin: refetch solo si el cambio es del día visible.
- Reserva pública: poll 60s + realtime; PaymentReturn con canal por turno.
- `React.memo` en `AppointmentCard` + `useCallback` en handlers del dashboard.

## 🎨 Diseño y experiencia
- Tokens unificados en Login, Settings y ScheduleEditor.
- `AdminLayout` + tema persistente entre `/admin/*`.
- Landing en `/`; Settings con tabs; tipografía de badges más legible.
- Empty state sin servicios + WhatsApp; logo/dirección; meta OG.
- Radiogroups con teclado; formularios con `id`/`htmlFor`.

## 🧩 Producto (2026-12-02)
- Cancelación cliente: `/cancel/:token` + RPC.
- Agenda manual validada en servidor (`create_manual_booking`).
- Marcar devolución de seña (`mark_refund_done`).
- Ventana de reserva y timezone editables; suscripción bloquea `tenants_public`.
- Analytics (`/admin/analytics`) y equipo (`/admin/staff`).
- Recordatorios en lote desde el panel + Edge Function `send-reminders`.
- Reintento de slug en registro ante colisión `23505`.

## ⚠️ Operación
1. Aplicar migraciones `20261130` y `20261202` en Supabase.
2. Desplegar Edge Functions (MP + `send-reminders`).
3. Confirmar que `pg_cron` quedó programado (o hacerlo a mano).
