# NivaTurnos

Gestor de turnos online con reservas públicas por comercio (`/mi-local`), panel de administración, señas con Mercado Pago o transferencia por alias, cancelación por el cliente, analytics y equipo.
Stack: React 19 · Vite · Tailwind 4 · Supabase (Postgres + Edge Functions).

## Puesta en marcha

```bash
npm install
cp .env.example .env.local   # completar VITE_SUPABASE_URL y VITE_SUPABASE_ANON_KEY
npm run dev
```

## Base de datos

En el SQL Editor de Supabase, en este orden:

1. `supabase/schema.sql` (baseline seguro para proyectos nuevos)
2. `supabase/migrations/20261130_hardening_and_payments.sql` (RPCs de reserva + Mercado Pago)
3. `supabase/migrations/20261202_product_improvements.sql` (cancelación, agenda manual, refunds, staff, analytics, cron)
4. `supabase/migrations/20261203_appointment_emails.sql` (email del cliente + flags de envío)
5. `supabase/migrations/20261203b_payment_result_page.sql`
6. `supabase/migrations/20261203c_delete_station.sql`
7. `supabase/migrations/20261203e_station_schedule_mode.sql` (horario general vs propio por puesto)
8. `supabase/migrations/20261203f_mp_oauth.sql` (Mercado Pago OAuth por comercio)
9. `supabase/migrations/20261203g_optional_phone.sql` (WhatsApp opcional en reserva pública)
10. `supabase/migrations/20261203h_require_contact_fields.sql` (exigir email/WhatsApp por comercio)
11. `supabase/migrations/20261203i_client_custom_fields.sql` (pestaña Cliente + campos personalizados)
12. `supabase/migrations/20261203j_alias_deposit.sql` (seña por alias / transferencia + confirmación del local)
13. `supabase/migrations/20261203k_transfer_reference.sql` (referencia opcional al informar transferencia)

La migración `20261202` intenta programar `expire_pending_appointments()` cada 5 minutos con `pg_cron` (si el plan lo permite).

## Edge Functions

Variables (Supabase → Edge Functions → Secrets):

| Variable | Descripción |
| --- | --- |
| `MP_CLIENT_ID` | App ID de tu aplicación en developers.mercadopago |
| `MP_CLIENT_SECRET` | Client Secret de la aplicación |
| `MP_REDIRECT_URI` | `https://<PROJECT>.supabase.co/functions/v1/mp-oauth-callback` |
| `MP_WEBHOOK_SECRET` | "Clave secreta" de Webhooks en el panel de MP |
| `APP_URL` | URL pública de la app, sin barra final |
| `RESEND_API_KEY` | API key de [Resend](https://resend.com) |
| `EMAIL_FROM` | Remitente verificado, ej. `NivaTurnos <turnos@tudominio.com>` |

```bash
supabase functions deploy create-deposit-preference
supabase functions deploy confirm-mp-payment
supabase functions deploy turnos-mp-webhook --no-verify-jwt
supabase functions deploy mp-oauth-start
supabase functions deploy mp-oauth-callback --no-verify-jwt
supabase functions deploy mp-oauth-disconnect
supabase functions deploy send-appointment-email
supabase functions deploy send-reminders --no-verify-jwt
```

### Mercado Pago por comercio (OAuth)

1. En [Mercado Pago Developers](https://www.mercadopago.com.ar/developers) creá una aplicación.
2. En la app: URLs de redireccionamiento = exactamente `MP_REDIRECT_URI`.
3. Activá el flujo Authorization Code con **PKCE (S256)**.
4. Seteá `MP_CLIENT_ID`, `MP_CLIENT_SECRET`, `MP_REDIRECT_URI`, `MP_WEBHOOK_SECRET`, `APP_URL`.
5. Ejecutá `20261203f_mp_oauth.sql` y desplegá las functions de arriba.
6. Webhooks → `.../functions/v1/turnos-mp-webhook` → evento **Pagos**.
7. En Configuración → Comercio, el dueño pulsa **Conectar Mercado Pago**. Las señas se acreditan en esa cuenta.

### Emails de turnos

1. Ejecutar `supabase/migrations/20261203_appointment_emails.sql`
2. Crear cuenta en Resend, verificar dominio y setear `RESEND_API_KEY` + `EMAIL_FROM`
3. Desplegar `send-appointment-email`, `send-reminders` y redesplegar `turnos-mp-webhook`
4. (Opcional) Cron horario de recordatorios:

```sql
select cron.schedule(
  'email-reminders-hourly',
  '5 * * * *',
  $$select net.http_post(
    url := 'https://<PROJECT>.supabase.co/functions/v1/send-reminders',
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'Authorization', 'Bearer <SERVICE_ROLE_KEY>'
    ),
    body := '{"mode":"cron"}'::jsonb
  )$$
);
```

En Mercado Pago → Webhooks, apuntar a `.../functions/v1/turnos-mp-webhook` y activar **Pagos**.

> Base Niva unificada (POS + Turnos): ver `supabase/NIVA_UNIFIED_DB.md`.

## Rutas

| Ruta | Uso |
| --- | --- |
| `/` | Landing del producto |
| `/login` | Acceso / registro de comercios |
| `/admin` | Agenda del día |
| `/admin/settings` | Configuración (tabs) |
| `/admin/analytics` | Métricas |
| `/admin/staff` | Equipo |
| `/:slug` | Reserva pública |
| `/cancel/:token` | Cancelación por el cliente |
