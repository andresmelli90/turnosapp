-- =====================================================================
-- Turnero SaaS · Horario por puesto: general vs propio (modo completo)
-- Si un puesto tiene CUALQUIER fila en schedules, no hereda el general
-- (días sin fila = cerrado). Si no tiene ninguna, usa el horario general.
-- =====================================================================

create or replace function public.create_public_booking(
  p_tenant_id uuid,
  p_service_id uuid,
  p_station_id uuid,
  p_date date,
  p_start_time time,
  p_client_name text,
  p_client_phone text,
  p_client_email text default null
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
  v_email    text := lower(btrim(coalesce(p_client_email, '')));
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
  if v_email = '' then
    v_email := null;
  elsif v_email !~ '^[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}$' then
    raise exception 'invalid_email';
  end if;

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
                     where own.station_id = v_station.id)))
    ) then
      v_fits := true;
      begin
        insert into public.appointments
          (tenant_id, station_id, service_id, client_name, client_phone, client_email, date,
           start_time, end_time, status, payment_status, deposit_amount, expires_at, cancel_token)
        values
          (p_tenant_id, v_station.id, p_service_id, v_name, v_phone, v_email, p_date,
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
    'client_email', v_email,
    'status', v_status,
    'payment_status', v_pay,
    'deposit_amount', v_amount,
    'expires_at', v_expires
  );
end;
$$;

grant execute on function public.create_public_booking(uuid, uuid, uuid, date, time, text, text, text) to anon, authenticated;

create or replace function public.create_manual_booking(
  p_station_id uuid,
  p_service_id uuid,
  p_date date,
  p_start_time time,
  p_client_name text,
  p_client_phone text,
  p_client_email text default null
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

  update public.appointments set status = 'cancelled'
   where tenant_id = v_tenant_id and status = 'pending_payment'
     and expires_at is not null and expires_at <= now();

  begin
    insert into public.appointments
      (tenant_id, station_id, service_id, client_name, client_phone, client_email, date,
       start_time, end_time, status, payment_status, deposit_amount, cancel_token)
    values
      (v_tenant_id, p_station_id, p_service_id, v_name, v_phone, v_email, p_date,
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
    'date', p_date,
    'start_time', p_start_time,
    'end_time', v_end,
    'status', 'confirmed',
    'payment_status', 'not_required',
    'deposit_amount', 0
  );
end;
$$;

grant execute on function public.create_manual_booking(uuid, uuid, date, time, text, text, text) to authenticated;
