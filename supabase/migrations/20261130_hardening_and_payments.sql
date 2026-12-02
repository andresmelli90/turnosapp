-- =====================================================================
-- Turnero SaaS · Migración de endurecimiento + pagos
-- Ejecutar UNA vez en el SQL Editor de Supabase (es idempotente).
--
-- Qué resuelve:
--  1. schema.sql no tenía las columnas de seña/Mercado Pago que usa el código.
--  2. Cualquiera con la anon key podía LEER nombre y teléfono de TODOS los
--     clientes (policy "Public read active appointments").
--  3. Cualquiera podía INSERTAR turnos con deposit_amount=0 o payment_status='paid'
--     (saltándose la seña) porque el cliente decidía esos valores.
--  4. Señas vencidas seguían bloqueando el horario en la base (el front las
--     ignoraba, y el cliente recibía "horario ocupado" sin motivo visible).
-- =====================================================================

-- ───────── 1. Columnas faltantes ─────────
alter table public.tenants  add column if not exists require_deposit boolean not null default false;
alter table public.tenants  add column if not exists default_deposit_amount numeric(10,2) not null default 0;
alter table public.tenants  add column if not exists timezone text not null default 'America/Argentina/Buenos_Aires';

alter table public.services add column if not exists require_deposit boolean;            -- null = hereda del comercio
alter table public.services add column if not exists deposit_amount numeric(10,2) not null default 0;

alter table public.appointments add column if not exists payment_status text not null default 'not_required';
alter table public.appointments add column if not exists deposit_amount numeric(10,2) not null default 0;
alter table public.appointments add column if not exists expires_at timestamptz;
alter table public.appointments add column if not exists mp_preference_id text;
alter table public.appointments add column if not exists mp_init_point text;
alter table public.appointments add column if not exists mp_payment_id text;

-- Estados válidos (agrega pending_payment, que el código usa pero el CHECK original rechazaba)
do $$
declare c record;
begin
  for c in
    select conname from pg_constraint
    where conrelid = 'public.appointments'::regclass and contype = 'c'
      and pg_get_constraintdef(oid) ilike '%status%'
  loop
    execute format('alter table public.appointments drop constraint %I', c.conname);
  end loop;
end $$;

alter table public.appointments
  add constraint appointments_status_check
  check (status in ('pending', 'pending_payment', 'confirmed', 'cancelled'));
alter table public.appointments
  add constraint appointments_payment_status_check
  check (payment_status in ('not_required', 'pending', 'paid', 'refund_needed'));

-- Slugs que chocan con rutas de la app
alter table public.tenants drop constraint if exists tenants_slug_reserved;
alter table public.tenants add constraint tenants_slug_reserved
  check (slug not in ('login', 'admin', 'api', 'assets')) not valid;

create index if not exists idx_appointments_pending_expiry
  on public.appointments (expires_at) where status = 'pending_payment';
create index if not exists idx_appointments_phone
  on public.appointments (tenant_id, client_phone);

-- ───────── 2. Vista pública del comercio (sin user_id ni datos de suscripción) ─────────
create or replace view public.tenants_public as
  select id, business_name, slug, phone, allow_station_choice,
         require_deposit, default_deposit_amount, timezone
  from public.tenants
  where subscription_status = 'active';

grant select on public.tenants_public to anon, authenticated;

-- ───────── 3. Cerrar lectura/inserción pública directa ─────────
drop policy if exists "Public read tenants" on public.tenants;
drop policy if exists "Public read active appointments" on public.appointments;
drop policy if exists "Public insert appointments" on public.appointments;
-- (el dueño sigue con sus policies "Owner manage ...")

-- ───────── 4. Horarios ocupados SIN datos personales ─────────
create or replace function public.get_busy_slots(p_tenant_id uuid, p_from date, p_to date)
returns table (station_id uuid, date date, start_time time, end_time time, status text, expires_at timestamptz)
language sql stable security definer set search_path = public as $$
  select a.station_id, a.date, a.start_time, a.end_time, a.status, a.expires_at
  from public.appointments a
  where a.tenant_id = p_tenant_id
    and a.date between p_from and least(p_to, p_from + 62)
    and a.status <> 'cancelled'
    and not (a.status = 'pending_payment' and a.expires_at is not null and a.expires_at <= now());
$$;

-- ───────── 5. Reserva pública validada en el servidor ─────────
-- El servidor decide estación, hora de fin, seña, estado y vencimiento.
-- Errores (message): tenant_not_found, service_not_found, station_not_found, invalid_name,
-- invalid_phone, date_out_of_range, slot_in_past, outside_schedule, slot_taken, too_many_bookings
create or replace function public.create_public_booking(
  p_tenant_id uuid,
  p_service_id uuid,
  p_station_id uuid,
  p_date date,
  p_start_time time,
  p_client_name text,
  p_client_phone text
) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_tenant   public.tenants%rowtype;
  v_service  public.services%rowtype;
  v_station  record;
  v_now      timestamp;
  v_end      time;
  v_dow      int;
  v_name     text := btrim(coalesce(p_client_name, ''));
  v_phone    text := btrim(coalesce(p_client_phone, ''));
  v_requires boolean;
  v_amount   numeric(10,2) := 0;
  v_status   text;
  v_pay      text;
  v_expires  timestamptz;
  v_id       uuid;
  v_fits     boolean := false;
begin
  select * into v_tenant from public.tenants where id = p_tenant_id and subscription_status = 'active';
  if not found then raise exception 'tenant_not_found'; end if;

  select * into v_service from public.services
   where id = p_service_id and tenant_id = p_tenant_id and is_active;
  if not found then raise exception 'service_not_found'; end if;

  if char_length(v_name) < 2 or char_length(v_name) > 80 then raise exception 'invalid_name'; end if;
  if v_phone !~ '^[0-9+()\s-]{8,20}$' then raise exception 'invalid_phone'; end if;

  v_now := now() at time zone v_tenant.timezone;
  if p_date < v_now::date or p_date > v_now::date + 60 then raise exception 'date_out_of_range'; end if;
  if (p_date + p_start_time) < v_now + interval '15 minutes' then raise exception 'slot_in_past'; end if;

  v_end := p_start_time + make_interval(mins => v_service.duration_minutes);
  if v_end <= p_start_time then raise exception 'outside_schedule'; end if;  -- cruzaría medianoche
  v_dow := extract(dow from p_date)::int;

  -- Límite anti-abuso: máx. 3 turnos activos por teléfono y comercio
  if (select count(*) from public.appointments
       where tenant_id = p_tenant_id and client_phone = v_phone
         and status in ('confirmed', 'pending_payment') and date >= v_now::date) >= 3 then
    raise exception 'too_many_bookings';
  end if;

  -- Liberar señas vencidas de este comercio antes de intentar reservar
  update public.appointments set status = 'cancelled'
   where tenant_id = p_tenant_id and status = 'pending_payment'
     and expires_at is not null and expires_at <= now();

  -- Seña (misma lógica que utils/deposit.js, pero decidida acá y no por el navegador)
  v_requires := case v_service.require_deposit
                  when true then true when false then false else v_tenant.require_deposit end;
  v_amount := case when v_service.deposit_amount > 0 then v_service.deposit_amount
                   else v_tenant.default_deposit_amount end;

  if v_requires and v_amount > 0 then
    v_status := 'pending_payment'; v_pay := 'pending'; v_expires := now() + interval '15 minutes';
  else
    v_status := 'confirmed'; v_pay := 'not_required'; v_amount := 0; v_expires := null;
  end if;

  if p_station_id is not null and not exists
     (select 1 from public.stations where id = p_station_id and tenant_id = p_tenant_id and is_active) then
    raise exception 'station_not_found';
  end if;

  for v_station in
    select s.id, s.name from public.stations s
     where s.tenant_id = p_tenant_id and s.is_active
       and (p_station_id is null or s.id = p_station_id)
     order by s.created_at
  loop
    -- ¿entra en el horario de esta estación (o el general si no tiene propio)?
    if exists (
      select 1 from public.schedules sc
       where sc.tenant_id = p_tenant_id and sc.day_of_week = v_dow
         and sc.start_time <= p_start_time and sc.end_time >= v_end
         and (sc.station_id = v_station.id
              or (sc.station_id is null and not exists (
                    select 1 from public.schedules own
                     where own.station_id = v_station.id and own.day_of_week = v_dow)))
    ) then
      v_fits := true;
      begin
        insert into public.appointments
          (tenant_id, station_id, service_id, client_name, client_phone, date,
           start_time, end_time, status, payment_status, deposit_amount, expires_at)
        values
          (p_tenant_id, v_station.id, p_service_id, v_name, v_phone, p_date,
           p_start_time, v_end, v_status, v_pay, v_amount, v_expires)
        returning id into v_id;
        exit;  -- reservado
      exception when exclusion_violation then
        v_id := null;  -- ocupado, probar la siguiente estación
      end;
    end if;
  end loop;

  if v_id is null then
    if v_fits then raise exception 'slot_taken'; else raise exception 'outside_schedule'; end if;
  end if;

  return jsonb_build_object(
    'id', v_id,
    'station_id', (select station_id from public.appointments where id = v_id),
    'station_name', (select st.name from public.appointments a join public.stations st on st.id = a.station_id where a.id = v_id),
    'service_name', v_service.name,
    'price', v_service.price,
    'date', p_date,
    'start_time', p_start_time,
    'end_time', v_end,
    'client_name', v_name,
    'status', v_status,
    'payment_status', v_pay,
    'deposit_amount', v_amount,
    'expires_at', v_expires
  );
end;
$$;

-- ───────── 6. Estado de un turno por su UUID (pantalla de retorno de Mercado Pago) ─────────
create or replace function public.get_appointment_status(p_id uuid)
returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'id', a.id,
    'status', a.status,
    'payment_status', a.payment_status,
    'deposit_amount', a.deposit_amount,
    'expires_at', a.expires_at,
    'date', a.date,
    'start_time', a.start_time,
    'end_time', a.end_time,
    'service_name', sv.name,
    'station_name', st.name,
    'business_name', t.business_name,
    'business_phone', t.phone,
    'timezone', t.timezone
  )
  from public.appointments a
  join public.services sv on sv.id = a.service_id
  join public.stations st on st.id = a.station_id
  join public.tenants  t  on t.id  = a.tenant_id
  where a.id = p_id;
$$;

grant execute on function public.get_busy_slots(uuid, date, date) to anon, authenticated;
grant execute on function public.create_public_booking(uuid, uuid, uuid, date, time, text, text) to anon, authenticated;
grant execute on function public.get_appointment_status(uuid) to anon, authenticated;

-- ───────── 7. Limpieza de señas vencidas ─────────
create or replace function public.expire_pending_appointments()
returns int language sql security definer set search_path = public as $$
  with u as (
    update public.appointments set status = 'cancelled'
     where status = 'pending_payment' and expires_at is not null and expires_at <= now()
    returning 1)
  select count(*)::int from u;
$$;
revoke all on function public.expire_pending_appointments() from public, anon, authenticated;

-- Opcional (recomendado): programarlo cada 5 minutos con pg_cron
--   create extension if not exists pg_cron;
--   select cron.schedule('expire-pending-appointments', '*/5 * * * *',
--                        $$select public.expire_pending_appointments()$$);

-- ───────── 8. Realtime para el panel del dueño ─────────
do $$
begin
  alter publication supabase_realtime add table public.appointments;
exception when duplicate_object then null;
          when undefined_object then null;
end $$;
