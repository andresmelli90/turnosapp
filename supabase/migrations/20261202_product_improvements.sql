-- =====================================================================
-- Turnero SaaS · Mejoras de producto (idempotente)
-- - Ventana de reserva configurable + branding
-- - Token de cancelación / reprogramación por el cliente
-- - Agenda manual validada en servidor
-- - Marcar devolución de seña
-- - Staff (acceso compartido de solo lectura/operación)
-- - Analytics agregados
-- - Cron de expiración de señas
-- =====================================================================

-- ───────── 1. Columnas de comercio ─────────
alter table public.tenants add column if not exists booking_window_days int not null default 14
  check (booking_window_days between 7 and 60);
alter table public.tenants add column if not exists logo_url text;
alter table public.tenants add column if not exists address text;

-- Slugs reservados ampliados
alter table public.tenants drop constraint if exists tenants_slug_reserved;
alter table public.tenants add constraint tenants_slug_reserved
  check (slug not in ('login', 'admin', 'api', 'assets', 'cancel', 'analytics', 'staff')) not valid;

-- ───────── 2. Cancelación por el cliente ─────────
alter table public.appointments add column if not exists cancel_token uuid default gen_random_uuid();
create unique index if not exists idx_appointments_cancel_token
  on public.appointments (cancel_token) where cancel_token is not null;

-- ───────── 3. Staff (miembros del comercio) ─────────
create table if not exists public.tenant_members (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid references public.tenants(id) on delete cascade not null,
  user_id uuid references auth.users(id) on delete cascade not null,
  role text not null default 'staff' check (role in ('owner', 'staff')),
  created_at timestamptz not null default now(),
  unique (tenant_id, user_id)
);

alter table public.tenant_members enable row level security;

drop policy if exists "Owner manage members" on public.tenant_members;
create policy "Owner manage members" on public.tenant_members for all
  using (tenant_id in (select id from public.tenants where user_id = auth.uid()))
  with check (tenant_id in (select id from public.tenants where user_id = auth.uid()));

drop policy if exists "Member read self" on public.tenant_members;
create policy "Member read self" on public.tenant_members for select
  using (user_id = auth.uid());

-- Helper: ¿el usuario actual es dueño o staff del tenant?
create or replace function public.is_tenant_member(p_tenant_id uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from public.tenants t where t.id = p_tenant_id and t.user_id = auth.uid()
  ) or exists (
    select 1 from public.tenant_members m where m.tenant_id = p_tenant_id and m.user_id = auth.uid()
  );
$$;

-- Ampliar policies del dueño para incluir staff (lectura/escritura operativa)
drop policy if exists "Owner manage appointments" on public.appointments;
create policy "Owner manage appointments" on public.appointments for all
  using (public.is_tenant_member(tenant_id))
  with check (public.is_tenant_member(tenant_id));

drop policy if exists "Owner manage stations" on public.stations;
create policy "Owner manage stations" on public.stations for all
  using (public.is_tenant_member(tenant_id))
  with check (public.is_tenant_member(tenant_id));

drop policy if exists "Owner manage services" on public.services;
create policy "Owner manage services" on public.services for select
  using (is_active or public.is_tenant_member(tenant_id));

drop policy if exists "Member manage services" on public.services;
create policy "Member manage services" on public.services for all
  using (public.is_tenant_member(tenant_id))
  with check (public.is_tenant_member(tenant_id));

drop policy if exists "Owner manage schedules" on public.schedules;
create policy "Owner manage schedules" on public.schedules for all
  using (public.is_tenant_member(tenant_id))
  with check (public.is_tenant_member(tenant_id));

drop policy if exists "Owner manage tenant" on public.tenants;
create policy "Owner manage tenant" on public.tenants for all
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

drop policy if exists "Member read tenant" on public.tenants;
create policy "Member read tenant" on public.tenants for select
  using (public.is_tenant_member(id));

-- ───────── 4. Vista pública actualizada ─────────
create or replace view public.tenants_public as
  select id, business_name, slug, phone, allow_station_choice,
         require_deposit, default_deposit_amount, timezone,
         booking_window_days, logo_url, address
  from public.tenants
  where subscription_status = 'active';

grant select on public.tenants_public to anon, authenticated;

-- ───────── 5. create_public_booking: ventana configurable + cancel_token ─────────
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
  v_token    uuid;
  v_fits     boolean := false;
  v_window   int;
begin
  select * into v_tenant from public.tenants where id = p_tenant_id and subscription_status = 'active';
  if not found then raise exception 'tenant_not_found'; end if;

  select * into v_service from public.services
   where id = p_service_id and tenant_id = p_tenant_id and is_active;
  if not found then raise exception 'service_not_found'; end if;

  if char_length(v_name) < 2 or char_length(v_name) > 80 then raise exception 'invalid_name'; end if;
  if v_phone !~ '^[0-9+()\s-]{8,20}$' then raise exception 'invalid_phone'; end if;

  v_window := coalesce(nullif(v_tenant.booking_window_days, 0), 14);
  v_now := now() at time zone v_tenant.timezone;
  if p_date < v_now::date or p_date > v_now::date + v_window then raise exception 'date_out_of_range'; end if;
  if (p_date + p_start_time) < v_now + interval '15 minutes' then raise exception 'slot_in_past'; end if;

  v_end := p_start_time + make_interval(mins => v_service.duration_minutes);
  if v_end <= p_start_time then raise exception 'outside_schedule'; end if;
  v_dow := extract(dow from p_date)::int;

  if (select count(*) from public.appointments
       where tenant_id = p_tenant_id and client_phone = v_phone
         and status in ('confirmed', 'pending_payment') and date >= v_now::date) >= 3 then
    raise exception 'too_many_bookings';
  end if;

  update public.appointments set status = 'cancelled'
   where tenant_id = p_tenant_id and status = 'pending_payment'
     and expires_at is not null and expires_at <= now();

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
           start_time, end_time, status, payment_status, deposit_amount, expires_at, cancel_token)
        values
          (p_tenant_id, v_station.id, p_service_id, v_name, v_phone, p_date,
           p_start_time, v_end, v_status, v_pay, v_amount, v_expires, gen_random_uuid())
        returning id, cancel_token into v_id, v_token;
        exit;
      exception when exclusion_violation then
        v_id := null;
      end;
    end if;
  end loop;

  if v_id is null then
    if v_fits then raise exception 'slot_taken'; else raise exception 'outside_schedule'; end if;
  end if;

  return jsonb_build_object(
    'id', v_id,
    'cancel_token', v_token,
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

-- ───────── 6. Cancelar / consultar por token ─────────
create or replace function public.get_booking_by_token(p_token uuid)
returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'id', a.id,
    'status', a.status,
    'payment_status', a.payment_status,
    'deposit_amount', a.deposit_amount,
    'date', a.date,
    'start_time', a.start_time,
    'end_time', a.end_time,
    'client_name', a.client_name,
    'service_name', sv.name,
    'station_name', st.name,
    'business_name', t.business_name,
    'business_phone', t.phone,
    'timezone', t.timezone,
    'slug', t.slug
  )
  from public.appointments a
  join public.services sv on sv.id = a.service_id
  join public.stations st on st.id = a.station_id
  join public.tenants  t  on t.id  = a.tenant_id
  where a.cancel_token = p_token;
$$;

create or replace function public.cancel_booking_by_token(p_token uuid)
returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_app public.appointments%rowtype;
  v_now timestamp;
  v_tz  text;
begin
  select a.* into v_app from public.appointments a where a.cancel_token = p_token;
  if not found then raise exception 'not_found'; end if;
  if v_app.status = 'cancelled' then
    return jsonb_build_object('ok', true, 'already', true);
  end if;

  select timezone into v_tz from public.tenants where id = v_app.tenant_id;
  v_now := now() at time zone coalesce(v_tz, 'America/Argentina/Buenos_Aires');
  if (v_app.date + v_app.start_time) < v_now + interval '2 hours' then
    raise exception 'too_late';
  end if;

  update public.appointments
     set status = 'cancelled'
   where id = v_app.id;

  return jsonb_build_object('ok', true, 'already', false);
end;
$$;

grant execute on function public.get_booking_by_token(uuid) to anon, authenticated;
grant execute on function public.cancel_booking_by_token(uuid) to anon, authenticated;

-- ───────── 7. Agenda manual validada ─────────
create or replace function public.create_manual_booking(
  p_station_id uuid,
  p_service_id uuid,
  p_date date,
  p_start_time time,
  p_client_name text,
  p_client_phone text
) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_tenant_id uuid;
  v_service  public.services%rowtype;
  v_station  public.stations%rowtype;
  v_tenant   public.tenants%rowtype;
  v_now      timestamp;
  v_end      time;
  v_dow      int;
  v_name     text := btrim(coalesce(p_client_name, ''));
  v_phone    text := nullif(btrim(coalesce(p_client_phone, '')), '');
  v_id       uuid;
  v_token    uuid;
begin
  select * into v_station from public.stations where id = p_station_id and is_active;
  if not found then raise exception 'station_not_found'; end if;
  v_tenant_id := v_station.tenant_id;

  if not public.is_tenant_member(v_tenant_id) then raise exception 'forbidden'; end if;

  select * into v_tenant from public.tenants where id = v_tenant_id;
  select * into v_service from public.services
   where id = p_service_id and tenant_id = v_tenant_id and is_active;
  if not found then raise exception 'service_not_found'; end if;

  if char_length(v_name) < 2 or char_length(v_name) > 80 then raise exception 'invalid_name'; end if;
  if v_phone is not null and v_phone !~ '^[0-9+()\s-]{8,20}$' then raise exception 'invalid_phone'; end if;
  if v_phone is null then v_phone := 'Sin teléfono'; end if;

  v_now := now() at time zone v_tenant.timezone;
  if p_date < v_now::date then raise exception 'date_in_past'; end if;
  if p_date = v_now::date and (p_date + p_start_time) < v_now then raise exception 'slot_in_past'; end if;

  v_end := p_start_time + make_interval(mins => v_service.duration_minutes);
  if v_end <= p_start_time then raise exception 'outside_schedule'; end if;
  v_dow := extract(dow from p_date)::int;

  if not exists (
    select 1 from public.schedules sc
     where sc.tenant_id = v_tenant_id and sc.day_of_week = v_dow
       and sc.start_time <= p_start_time and sc.end_time >= v_end
       and (sc.station_id = p_station_id
            or (sc.station_id is null and not exists (
                  select 1 from public.schedules own
                   where own.station_id = p_station_id and own.day_of_week = v_dow)))
  ) then
    raise exception 'outside_schedule';
  end if;

  update public.appointments set status = 'cancelled'
   where tenant_id = v_tenant_id and status = 'pending_payment'
     and expires_at is not null and expires_at <= now();

  begin
    insert into public.appointments
      (tenant_id, station_id, service_id, client_name, client_phone, date,
       start_time, end_time, status, payment_status, deposit_amount, cancel_token)
    values
      (v_tenant_id, p_station_id, p_service_id, v_name, v_phone, p_date,
       p_start_time, v_end, 'confirmed', 'not_required', 0, gen_random_uuid())
    returning id, cancel_token into v_id, v_token;
  exception when exclusion_violation then
    raise exception 'slot_taken';
  end;

  return jsonb_build_object(
    'id', v_id,
    'cancel_token', v_token,
    'station_id', p_station_id,
    'service_id', p_service_id,
    'client_name', v_name,
    'client_phone', v_phone,
    'date', p_date,
    'start_time', p_start_time,
    'end_time', v_end,
    'status', 'confirmed',
    'payment_status', 'not_required',
    'deposit_amount', 0
  );
end;
$$;

grant execute on function public.create_manual_booking(uuid, uuid, date, time, text, text) to authenticated;

-- ───────── 8. Marcar devolución hecha ─────────
create or replace function public.mark_refund_done(p_appointment_id uuid)
returns void
language plpgsql security definer set search_path = public as $$
declare
  v_tenant_id uuid;
begin
  select tenant_id into v_tenant_id from public.appointments where id = p_appointment_id;
  if v_tenant_id is null then raise exception 'not_found'; end if;
  if not public.is_tenant_member(v_tenant_id) then raise exception 'forbidden'; end if;

  update public.appointments
     set payment_status = 'paid', status = 'cancelled'
   where id = p_appointment_id and payment_status = 'refund_needed';
end;
$$;

grant execute on function public.mark_refund_done(uuid) to authenticated;

-- ───────── 9. Analytics del comercio (últimos N días) ─────────
create or replace function public.get_tenant_analytics(p_days int default 30)
returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  v_tenant_id uuid;
  v_from date;
begin
  select id into v_tenant_id from public.tenants where user_id = auth.uid()
  union
  select tenant_id from public.tenant_members where user_id = auth.uid()
  limit 1;

  if v_tenant_id is null then raise exception 'forbidden'; end if;
  v_from := (now() at time zone 'UTC')::date - greatest(1, least(coalesce(p_days, 30), 90));

  return (
    select jsonb_build_object(
      'from', v_from,
      'days', p_days,
      'total', count(*) filter (where status <> 'cancelled'),
      'confirmed', count(*) filter (where status = 'confirmed'),
      'cancelled', count(*) filter (where status = 'cancelled'),
      'pending_payment', count(*) filter (where status = 'pending_payment'),
      'deposits_paid', coalesce(sum(deposit_amount) filter (where payment_status = 'paid'), 0),
      'deposits_pending', coalesce(sum(deposit_amount) filter (where payment_status = 'pending'), 0),
      'refunds_needed', count(*) filter (where payment_status = 'refund_needed'),
      'reminders_sent', count(*) filter (where reminder_sent),
      'by_day', coalesce((
        select jsonb_agg(row_to_json(d) order by d.day)
        from (
          select a.date as day,
                 count(*) filter (where a.status <> 'cancelled') as total,
                 count(*) filter (where a.status = 'cancelled') as cancelled
          from public.appointments a
          where a.tenant_id = v_tenant_id and a.date >= v_from
          group by a.date
        ) d
      ), '[]'::jsonb)
    )
    from public.appointments
    where tenant_id = v_tenant_id and date >= v_from
  );
end;
$$;

grant execute on function public.get_tenant_analytics(int) to authenticated;

-- ───────── 10. get_appointment_status incluye cancel_token ─────────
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
    'cancel_token', a.cancel_token,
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

-- ───────── 11. Expiración + pg_cron (si está disponible) ─────────
create or replace function public.expire_pending_appointments()
returns int language sql security definer set search_path = public as $$
  with u as (
    update public.appointments set status = 'cancelled'
     where status = 'pending_payment' and expires_at is not null and expires_at <= now()
    returning 1)
  select count(*)::int from u;
$$;
revoke all on function public.expire_pending_appointments() from public, anon, authenticated;

do $setup_cron$
begin
  create extension if not exists pg_cron;
exception when others then
  raise notice 'pg_cron no disponible: la extensión no se pudo crear.';
end $setup_cron$;

do $schedule_cron$
begin
  -- Quitar job previo si existe (ignorar si no está)
  begin
    perform cron.unschedule('expire-pending-appointments');
  exception when others then null;
  end;

  -- Usar comillas simples (no $$) para no romper el bloque DO
  perform cron.schedule(
    'expire-pending-appointments',
    '*/5 * * * *',
    'select public.expire_pending_appointments()'
  );
exception when others then
  raise notice 'pg_cron no disponible: programá expire_pending_appointments() manualmente cada 5 min.';
end $schedule_cron$;

-- Backfill cancel_token
update public.appointments set cancel_token = gen_random_uuid() where cancel_token is null;
