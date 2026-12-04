-- Código corto de reserva + gestión pública (consulta / cancelar / reprogramar).

alter table public.appointments
  add column if not exists booking_code text;

-- Genera códigos legibles (sin 0/O/1/I/L).
create or replace function public.generate_booking_code()
returns text
language plpgsql
volatile
set search_path = public
as $$
declare
  alphabet text := 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  candidate text;
  i int;
  attempts int := 0;
begin
  loop
    attempts := attempts + 1;
    candidate := '';
    for i in 1..6 loop
      candidate := candidate || substr(alphabet, 1 + floor(random() * length(alphabet))::int, 1);
    end loop;

    exit when not exists (
      select 1 from public.appointments where booking_code = candidate
    );

    if attempts > 40 then
      -- Fallback ultra-único
      candidate := upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 8));
      exit;
    end if;
  end loop;

  return candidate;
end;
$$;

create or replace function public.appointments_set_booking_code()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  if new.booking_code is null or btrim(new.booking_code) = '' then
    new.booking_code := public.generate_booking_code();
  else
    new.booking_code := upper(regexp_replace(new.booking_code, '[^A-Za-z0-9]', '', 'g'));
  end if;
  return new;
end;
$$;

drop trigger if exists trg_appointments_booking_code on public.appointments;
create trigger trg_appointments_booking_code
  before insert on public.appointments
  for each row
  execute function public.appointments_set_booking_code();

-- Backfill turnos existentes
do $$
declare
  r record;
begin
  for r in
    select id from public.appointments where booking_code is null
  loop
    update public.appointments
       set booking_code = public.generate_booking_code()
     where id = r.id;
  end loop;
end $$;

alter table public.appointments
  alter column booking_code set not null;

create unique index if not exists idx_appointments_booking_code
  on public.appointments (booking_code);

create or replace function public.normalize_booking_code(p_code text)
returns text
language sql
immutable
set search_path = public
as $$
  select upper(regexp_replace(coalesce(p_code, ''), '[^A-Za-z0-9]', '', 'g'));
$$;

-- Detalle para gestionar (por token UUID)
create or replace function public.get_booking_by_token(p_token uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_now timestamp;
  v_tz text;
  v_row record;
  v_start timestamp;
  v_can boolean;
begin
  select
    a.id,
    a.tenant_id,
    a.station_id,
    a.service_id,
    a.status,
    a.payment_status,
    a.deposit_amount,
    a.deposit_method,
    a.date,
    a.start_time,
    a.end_time,
    a.client_name,
    a.client_phone,
    a.client_email,
    a.cancel_token,
    a.booking_code,
    sv.name as service_name,
    sv.duration_minutes,
    st.name as station_name,
    t.business_name,
    t.phone as business_phone,
    t.timezone,
    t.slug,
    t.allow_station_choice
  into v_row
  from public.appointments a
  join public.services sv on sv.id = a.service_id
  join public.stations st on st.id = a.station_id
  join public.tenants t on t.id = a.tenant_id
  where a.cancel_token = p_token;

  if not found then
    return null;
  end if;

  v_tz := coalesce(v_row.timezone, 'America/Argentina/Buenos_Aires');
  v_now := now() at time zone v_tz;
  v_start := v_row.date + v_row.start_time;
  v_can := v_row.status <> 'cancelled' and v_start >= v_now + interval '2 hours';

  return jsonb_build_object(
    'id', v_row.id,
    'tenant_id', v_row.tenant_id,
    'station_id', v_row.station_id,
    'service_id', v_row.service_id,
    'status', v_row.status,
    'payment_status', v_row.payment_status,
    'deposit_amount', v_row.deposit_amount,
    'deposit_method', v_row.deposit_method,
    'date', v_row.date,
    'start_time', v_row.start_time,
    'end_time', v_row.end_time,
    'client_name', v_row.client_name,
    'client_phone', v_row.client_phone,
    'client_email', v_row.client_email,
    'cancel_token', v_row.cancel_token,
    'booking_code', v_row.booking_code,
    'service_name', v_row.service_name,
    'duration_minutes', v_row.duration_minutes,
    'station_name', v_row.station_name,
    'business_name', v_row.business_name,
    'business_phone', v_row.business_phone,
    'timezone', v_row.timezone,
    'slug', v_row.slug,
    'allow_station_choice', coalesce(v_row.allow_station_choice, false),
    'can_cancel', v_can,
    'can_reschedule', v_can
  );
end;
$$;

grant execute on function public.get_booking_by_token(uuid) to anon, authenticated;

-- Detalle por código corto
create or replace function public.get_booking_by_code(p_code text)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_norm text := public.normalize_booking_code(p_code);
  v_token uuid;
begin
  if v_norm is null or char_length(v_norm) < 4 then
    return null;
  end if;

  select cancel_token into v_token
    from public.appointments
   where booking_code = v_norm
   limit 1;

  if v_token is null then
    return null;
  end if;

  return public.get_booking_by_token(v_token);
end;
$$;

grant execute on function public.get_booking_by_code(text) to anon, authenticated;

-- Reprogramar desde el link/código del cliente
create or replace function public.reschedule_booking_by_token(
  p_token uuid,
  p_station_id uuid,
  p_date date,
  p_start_time time
) returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_app public.appointments%rowtype;
  v_station public.stations%rowtype;
  v_tenant public.tenants%rowtype;
  v_service public.services%rowtype;
  v_now timestamp;
  v_end time;
  v_dow int;
  v_start_ts timestamp;
begin
  select * into v_app from public.appointments where cancel_token = p_token;
  if not found then raise exception 'not_found'; end if;
  if v_app.status = 'cancelled' then raise exception 'appointment_cancelled'; end if;

  select * into v_tenant from public.tenants where id = v_app.tenant_id;
  v_now := now() at time zone coalesce(v_tenant.timezone, 'America/Argentina/Buenos_Aires');
  v_start_ts := v_app.date + v_app.start_time;
  if v_start_ts < v_now + interval '2 hours' then
    raise exception 'too_late';
  end if;

  select * into v_station
    from public.stations
   where id = p_station_id
     and tenant_id = v_app.tenant_id
     and is_active;
  if not found then raise exception 'station_not_found'; end if;

  select * into v_service
    from public.services
   where id = v_app.service_id
     and tenant_id = v_app.tenant_id;
  if not found then raise exception 'service_not_found'; end if;

  if p_date < v_now::date then raise exception 'date_in_past'; end if;
  if p_date = v_now::date and (p_date + p_start_time) < v_now + interval '15 minutes' then
    raise exception 'slot_in_past';
  end if;

  v_end := p_start_time + make_interval(mins => greatest(coalesce(v_service.duration_minutes, 30), 5));
  if v_end <= p_start_time then raise exception 'outside_schedule'; end if;
  v_dow := extract(dow from p_date)::int;

  if not exists (
    select 1 from public.schedules sc
     where sc.tenant_id = v_app.tenant_id and sc.day_of_week = v_dow
       and sc.start_time <= p_start_time and sc.end_time >= v_end
       and (sc.station_id = p_station_id
            or (sc.station_id is null and not exists (
                  select 1 from public.schedules own
                   where own.station_id = p_station_id)))
  ) then
    raise exception 'outside_schedule';
  end if;

  if public.slot_is_blocked(v_app.tenant_id, p_station_id, p_date, p_start_time, v_end) then
    raise exception 'schedule_blocked';
  end if;

  update public.appointments set status = 'cancelled'
   where tenant_id = v_app.tenant_id and status = 'pending_payment'
     and expires_at is not null and expires_at <= now()
     and transfer_reported_at is null;

  if v_app.station_id = p_station_id
     and v_app.date = p_date
     and v_app.start_time = p_start_time then
    return public.get_booking_by_token(p_token);
  end if;

  begin
    update public.appointments
       set station_id = p_station_id,
           date = p_date,
           start_time = p_start_time,
           end_time = v_end,
           reminder_sent = false,
           email_reminder_sent_at = null
     where id = v_app.id;
  exception when exclusion_violation then
    raise exception 'slot_taken';
  end;

  return public.get_booking_by_token(p_token);
end;
$$;

grant execute on function public.reschedule_booking_by_token(uuid, uuid, date, time) to anon, authenticated;

-- Incluir código en estado público post-pago / confirmación
create or replace function public.get_appointment_status(p_id uuid)
returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'id', a.id,
    'status', a.status,
    'payment_status', a.payment_status,
    'deposit_amount', a.deposit_amount,
    'deposit_method', a.deposit_method,
    'transfer_reported_at', a.transfer_reported_at,
    'transfer_reference', a.transfer_reference,
    'expires_at', a.expires_at,
    'date', a.date,
    'start_time', a.start_time,
    'end_time', a.end_time,
    'cancel_token', a.cancel_token,
    'booking_code', a.booking_code,
    'service_name', sv.name,
    'station_name', st.name,
    'business_name', t.business_name,
    'business_phone', t.phone,
    'timezone', t.timezone,
    'booking_slug', t.slug,
    'transfer_alias', case when a.deposit_method = 'alias' then t.transfer_alias end,
    'transfer_holder_name', case when a.deposit_method = 'alias' then t.transfer_holder_name end,
    'transfer_cuit', case when a.deposit_method = 'alias' then t.transfer_cuit end,
    'transfer_notes', case when a.deposit_method = 'alias' then t.transfer_notes end
  )
  from public.appointments a
  join public.services sv on sv.id = a.service_id
  join public.stations st on st.id = a.station_id
  join public.tenants  t  on t.id  = a.tenant_id
  where a.id = p_id;
$$;

grant execute on function public.get_appointment_status(uuid) to anon, authenticated;
