-- Feriados / bloqueos de agenda (día completo, rango de fechas o franja horaria).

create table if not exists public.schedule_blocks (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  station_id uuid references public.stations(id) on delete cascade,
  start_date date not null,
  end_date date not null,
  start_time time,
  end_time time,
  title text not null default 'Cerrado',
  created_at timestamptz not null default now(),
  constraint schedule_blocks_date_range check (end_date >= start_date),
  constraint schedule_blocks_time_range check (
    (start_time is null and end_time is null)
    or (
      start_time is not null
      and end_time is not null
      and end_time > start_time
    )
  )
);

create index if not exists idx_schedule_blocks_tenant_dates
  on public.schedule_blocks (tenant_id, start_date, end_date);

create index if not exists idx_schedule_blocks_station
  on public.schedule_blocks (station_id);

alter table public.schedule_blocks enable row level security;

drop policy if exists "Public read schedule_blocks" on public.schedule_blocks;
create policy "Public read schedule_blocks" on public.schedule_blocks
  for select using (true);

drop policy if exists "Member manage schedule_blocks" on public.schedule_blocks;
create policy "Member manage schedule_blocks" on public.schedule_blocks
  for all
  using (public.is_tenant_member(tenant_id))
  with check (public.is_tenant_member(tenant_id));

grant select on public.schedule_blocks to anon, authenticated;
grant insert, update, delete on public.schedule_blocks to authenticated;

-- ¿El slot cae dentro de un feriado/bloqueo?
create or replace function public.slot_is_blocked(
  p_tenant_id uuid,
  p_station_id uuid,
  p_date date,
  p_start time,
  p_end time
) returns boolean
language sql
stable
set search_path = public
as $$
  select exists (
    select 1
      from public.schedule_blocks b
     where b.tenant_id = p_tenant_id
       and p_date between b.start_date and b.end_date
       and (b.station_id is null or b.station_id = p_station_id)
       and (
         (b.start_time is null and b.end_time is null)
         or (b.start_time < p_end and b.end_time > p_start)
       )
  );
$$;

grant execute on function public.slot_is_blocked(uuid, uuid, date, time, time) to anon, authenticated;

-- ───────── create_public_booking: respeta bloqueos ─────────
create or replace function public.create_public_booking(
  p_tenant_id uuid,
  p_service_id uuid,
  p_station_id uuid,
  p_date date,
  p_start_time time,
  p_client_name text,
  p_client_phone text,
  p_client_email text default null,
  p_custom_fields jsonb default '{}'::jsonb,
  p_deposit_method text default null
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
  v_phone    text := nullif(btrim(coalesce(p_client_phone, '')), '');
  v_email    text := lower(btrim(coalesce(p_client_email, '')));
  v_custom   jsonb;
  v_requires boolean;
  v_amount   numeric(10,2) := 0;
  v_status   text;
  v_pay      text;
  v_expires  timestamptz;
  v_method   text;
  v_mp_ok    boolean;
  v_alias_ok boolean;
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

  if not coalesce(v_tenant.ask_client_phone, true) then
    v_phone := 'Sin teléfono';
  elsif v_phone is null then
    if coalesce(v_tenant.require_client_phone, false) then
      raise exception 'invalid_phone';
    end if;
    v_phone := 'Sin teléfono';
  elsif v_phone !~ '^[0-9+()\s-]{8,20}$' then
    raise exception 'invalid_phone';
  end if;

  if not coalesce(v_tenant.ask_client_email, true) then
    v_email := null;
  elsif v_email = '' or v_email is null then
    if coalesce(v_tenant.require_client_email, false) then
      raise exception 'invalid_email';
    end if;
    v_email := null;
  elsif v_email !~ '^[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}$' then
    raise exception 'invalid_email';
  end if;

  v_custom := public.validate_custom_fields(p_tenant_id, p_custom_fields);

  v_window := coalesce(nullif(v_tenant.booking_window_days, 0), 14);
  v_now := now() at time zone v_tenant.timezone;
  if p_date < v_now::date or p_date > v_now::date + v_window then raise exception 'date_out_of_range'; end if;
  if (p_date + p_start_time) < v_now + interval '15 minutes' then raise exception 'slot_in_past'; end if;

  v_end := p_start_time + make_interval(mins => v_service.duration_minutes);
  if v_end <= p_start_time then raise exception 'outside_schedule'; end if;
  v_dow := extract(dow from p_date)::int;

  if v_phone <> 'Sin teléfono' and (select count(*) from public.appointments
       where tenant_id = p_tenant_id and client_phone = v_phone
         and status in ('confirmed', 'pending_payment') and date >= v_now::date) >= 3 then
    raise exception 'too_many_bookings';
  end if;

  update public.appointments set status = 'cancelled'
   where tenant_id = p_tenant_id and status = 'pending_payment'
     and expires_at is not null and expires_at <= now()
     and transfer_reported_at is null;

  v_requires := case v_service.require_deposit
                  when true then true when false then false else v_tenant.require_deposit end;
  v_amount := case when v_service.deposit_amount > 0 then v_service.deposit_amount
                   else v_tenant.default_deposit_amount end;

  v_mp_ok := v_tenant.mp_connected_at is not null;
  v_alias_ok := coalesce(v_tenant.alias_transfer_enabled, false)
                and nullif(btrim(coalesce(v_tenant.transfer_alias, '')), '') is not null;

  if v_requires and v_amount > 0 then
    v_method := nullif(lower(btrim(coalesce(p_deposit_method, ''))), '');

    if v_method is null then
      if v_mp_ok and not v_alias_ok then
        v_method := 'mercadopago';
      elsif v_alias_ok and not v_mp_ok then
        v_method := 'alias';
      elsif v_mp_ok and v_alias_ok then
        raise exception 'deposit_method_required';
      else
        raise exception 'deposit_unavailable';
      end if;
    elsif v_method = 'mercadopago' then
      if not v_mp_ok then raise exception 'deposit_method_unavailable'; end if;
    elsif v_method = 'alias' then
      if not v_alias_ok then raise exception 'deposit_method_unavailable'; end if;
    else
      raise exception 'deposit_method_unavailable';
    end if;

    v_status := 'pending_payment';
    v_pay := 'pending';
    v_expires := case when v_method = 'alias'
                      then now() + interval '24 hours'
                      else now() + interval '15 minutes' end;
  else
    v_status := 'confirmed';
    v_pay := 'not_required';
    v_amount := 0;
    v_expires := null;
    v_method := null;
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
                     where own.station_id = v_station.id)))
    ) and not public.slot_is_blocked(p_tenant_id, v_station.id, p_date, p_start_time, v_end) then
      v_fits := true;
      begin
        insert into public.appointments
          (tenant_id, station_id, service_id, client_name, client_phone, client_email, custom_fields, date,
           start_time, end_time, status, payment_status, deposit_amount, expires_at, deposit_method, cancel_token)
        values
          (p_tenant_id, v_station.id, p_service_id, v_name, v_phone, v_email, v_custom, p_date,
           p_start_time, v_end, v_status, v_pay, v_amount, v_expires, v_method, gen_random_uuid())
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
    'client_email', v_email,
    'custom_fields', v_custom,
    'status', v_status,
    'payment_status', v_pay,
    'deposit_amount', v_amount,
    'deposit_method', v_method,
    'expires_at', v_expires
  );
end;
$$;

grant execute on function public.create_public_booking(uuid, uuid, uuid, date, time, text, text, text, jsonb, text) to anon, authenticated;

-- ───────── create_manual_booking: respeta bloqueos ─────────
create or replace function public.create_manual_booking(
  p_station_id uuid,
  p_service_id uuid,
  p_date date,
  p_start_time time,
  p_client_name text,
  p_client_phone text,
  p_client_email text default null,
  p_custom_fields jsonb default '{}'::jsonb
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
  v_email    text := lower(btrim(coalesce(p_client_email, '')));
  v_custom   jsonb;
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

  if v_email = '' then
    v_email := null;
  elsif v_email !~ '^[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}$' then
    raise exception 'invalid_email';
  end if;

  v_custom := public.validate_custom_fields(v_tenant_id, p_custom_fields);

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
                   where own.station_id = p_station_id)))
  ) then
    raise exception 'outside_schedule';
  end if;

  if public.slot_is_blocked(v_tenant_id, p_station_id, p_date, p_start_time, v_end) then
    raise exception 'schedule_blocked';
  end if;

  update public.appointments set status = 'cancelled'
   where tenant_id = v_tenant_id and status = 'pending_payment'
     and expires_at is not null and expires_at <= now()
     and transfer_reported_at is null;

  begin
    insert into public.appointments
      (tenant_id, station_id, service_id, client_name, client_phone, client_email, custom_fields, date,
       start_time, end_time, status, payment_status, deposit_amount, cancel_token)
    values
      (v_tenant_id, p_station_id, p_service_id, v_name, v_phone, v_email, v_custom, p_date,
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
    'client_email', v_email,
    'custom_fields', v_custom,
    'date', p_date,
    'start_time', p_start_time,
    'end_time', v_end,
    'status', 'confirmed',
    'payment_status', 'not_required',
    'deposit_amount', 0
  );
end;
$$;

grant execute on function public.create_manual_booking(uuid, uuid, date, time, text, text, text, jsonb) to authenticated;

-- ───────── reschedule_appointment: respeta bloqueos ─────────
create or replace function public.reschedule_appointment(
  p_appointment_id uuid,
  p_station_id uuid,
  p_date date,
  p_start_time time
) returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_app      public.appointments%rowtype;
  v_station  public.stations%rowtype;
  v_tenant   public.tenants%rowtype;
  v_service  public.services%rowtype;
  v_now      timestamp;
  v_end      time;
  v_dow      int;
begin
  select * into v_app
    from public.appointments
   where id = p_appointment_id;

  if not found then
    raise exception 'appointment_not_found';
  end if;

  if v_app.status = 'cancelled' then
    raise exception 'appointment_cancelled';
  end if;

  if not public.is_tenant_member(v_app.tenant_id) then
    raise exception 'forbidden';
  end if;

  select * into v_tenant from public.tenants where id = v_app.tenant_id;

  select * into v_station
    from public.stations
   where id = p_station_id
     and tenant_id = v_app.tenant_id
     and is_active;
  if not found then
    raise exception 'station_not_found';
  end if;

  select * into v_service
    from public.services
   where id = v_app.service_id
     and tenant_id = v_app.tenant_id;
  if not found then
    raise exception 'service_not_found';
  end if;

  v_now := now() at time zone v_tenant.timezone;
  if p_date < v_now::date then
    raise exception 'date_in_past';
  end if;
  if p_date = v_now::date and (p_date + p_start_time) < v_now then
    raise exception 'slot_in_past';
  end if;

  v_end := p_start_time + make_interval(mins => greatest(coalesce(v_service.duration_minutes, 30), 5));
  if v_end <= p_start_time then
    raise exception 'outside_schedule';
  end if;

  v_dow := extract(dow from p_date)::int;

  if not exists (
    select 1
      from public.schedules sc
     where sc.tenant_id = v_app.tenant_id
       and sc.day_of_week = v_dow
       and sc.start_time <= p_start_time
       and sc.end_time >= v_end
       and (
         sc.station_id = p_station_id
         or (
           sc.station_id is null
           and not exists (
             select 1
               from public.schedules own
              where own.station_id = p_station_id
           )
         )
       )
  ) then
    raise exception 'outside_schedule';
  end if;

  if public.slot_is_blocked(v_app.tenant_id, p_station_id, p_date, p_start_time, v_end) then
    raise exception 'schedule_blocked';
  end if;

  update public.appointments
     set status = 'cancelled'
   where tenant_id = v_app.tenant_id
     and status = 'pending_payment'
     and expires_at is not null
     and expires_at <= now()
     and transfer_reported_at is null;

  if v_app.station_id = p_station_id
     and v_app.date = p_date
     and v_app.start_time = p_start_time then
    return jsonb_build_object(
      'id', v_app.id,
      'station_id', v_app.station_id,
      'service_id', v_app.service_id,
      'date', v_app.date,
      'start_time', v_app.start_time,
      'end_time', v_app.end_time,
      'status', v_app.status,
      'payment_status', v_app.payment_status,
      'unchanged', true
    );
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
  exception
    when exclusion_violation then
      raise exception 'slot_taken';
  end;

  return jsonb_build_object(
    'id', v_app.id,
    'station_id', p_station_id,
    'service_id', v_app.service_id,
    'date', p_date,
    'start_time', p_start_time,
    'end_time', v_end,
    'status', v_app.status,
    'payment_status', v_app.payment_status,
    'reminder_sent', false,
    'email_reminder_sent_at', null,
    'unchanged', false
  );
end;
$$;

grant execute on function public.reschedule_appointment(uuid, uuid, date, time) to authenticated;
