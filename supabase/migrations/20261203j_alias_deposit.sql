-- =====================================================================
-- Turnero SaaS · Seña por alias (transferencia) además de Mercado Pago
-- =====================================================================

-- ───────── 1. Config del comercio ─────────
alter table public.tenants
  add column if not exists alias_transfer_enabled boolean not null default false;

alter table public.tenants
  add column if not exists transfer_alias text;

alter table public.tenants
  add column if not exists transfer_holder_name text;

alter table public.tenants
  add column if not exists transfer_cuit text;

alter table public.tenants
  add column if not exists transfer_notes text;

-- Sin alias cargado no puede quedar habilitado
update public.tenants
   set alias_transfer_enabled = false
 where alias_transfer_enabled
   and nullif(btrim(coalesce(transfer_alias, '')), '') is null;

-- ───────── 2. Método de seña en el turno ─────────
alter table public.appointments
  add column if not exists deposit_method text
    check (deposit_method is null or deposit_method in ('mercadopago', 'alias'));

alter table public.appointments
  add column if not exists transfer_reported_at timestamptz;

create index if not exists idx_appointments_transfer_reported
  on public.appointments (tenant_id, transfer_reported_at)
  where transfer_reported_at is not null and payment_status = 'pending';

-- ───────── 3. Vista pública ─────────
drop view if exists public.tenants_public;
create view public.tenants_public as
  select id, business_name, slug, phone, allow_station_choice,
         require_deposit, default_deposit_amount, timezone,
         booking_window_days, logo_url, address,
         ask_client_email, require_client_email,
         ask_client_phone, require_client_phone,
         alias_transfer_enabled, transfer_alias, transfer_holder_name,
         transfer_cuit, transfer_notes,
         (mp_connected_at is not null) as deposit_mp_available
  from public.tenants
  where subscription_status = 'active';

grant select on public.tenants_public to anon, authenticated;

-- ───────── 4. create_public_booking con método de seña ─────────
drop function if exists public.create_public_booking(uuid, uuid, uuid, date, time, text, text, text, jsonb);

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
    -- Transferencia: más tiempo. MP: 15 min como hasta ahora.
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
    ) then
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

-- ───────── 5. Cliente informa que transfirió ─────────
create or replace function public.report_deposit_transfer(p_appointment_id uuid)
returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_row public.appointments%rowtype;
begin
  select * into v_row from public.appointments where id = p_appointment_id;
  if not found then raise exception 'not_found'; end if;

  if v_row.status <> 'pending_payment' or v_row.payment_status <> 'pending' then
    raise exception 'not_pending';
  end if;

  if v_row.deposit_method <> 'alias' then
    raise exception 'not_alias';
  end if;

  if v_row.expires_at is not null and v_row.expires_at <= now() and v_row.transfer_reported_at is null then
    raise exception 'expired';
  end if;

  if v_row.transfer_reported_at is not null then
    return jsonb_build_object(
      'id', v_row.id,
      'transfer_reported_at', v_row.transfer_reported_at,
      'already_reported', true
    );
  end if;

  update public.appointments
     set transfer_reported_at = now(),
         -- Congela el hold mientras el local confirma (no vence por cron)
         expires_at = greatest(coalesce(expires_at, now()), now()) + interval '48 hours'
   where id = p_appointment_id
  returning * into v_row;

  return jsonb_build_object(
    'id', v_row.id,
    'transfer_reported_at', v_row.transfer_reported_at,
    'already_reported', false
  );
end;
$$;

grant execute on function public.report_deposit_transfer(uuid) to anon, authenticated;

-- ───────── 6. Dueño confirma transferencia (seña acreditada) ─────────
create or replace function public.confirm_deposit_transfer(p_appointment_id uuid)
returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_tenant_id uuid;
  v_row public.appointments%rowtype;
begin
  select a.* into v_row
    from public.appointments a
   where a.id = p_appointment_id;

  if not found then raise exception 'not_found'; end if;

  v_tenant_id := v_row.tenant_id;
  if not exists (
    select 1 from public.tenants t
     where t.id = v_tenant_id and t.user_id = auth.uid()
  ) and not exists (
    select 1 from public.tenant_members m
     where m.tenant_id = v_tenant_id and m.user_id = auth.uid()
  ) then
    raise exception 'forbidden';
  end if;

  if v_row.payment_status = 'paid' and v_row.status = 'confirmed' then
    return jsonb_build_object(
      'id', v_row.id,
      'status', v_row.status,
      'payment_status', v_row.payment_status,
      'already_confirmed', true
    );
  end if;

  if v_row.payment_status <> 'pending' and v_row.status <> 'pending_payment' then
    raise exception 'not_pending';
  end if;

  update public.appointments
     set payment_status = 'paid',
         status = 'confirmed',
         expires_at = null
   where id = p_appointment_id
  returning * into v_row;

  return jsonb_build_object(
    'id', v_row.id,
    'status', v_row.status,
    'payment_status', v_row.payment_status,
    'deposit_method', v_row.deposit_method,
    'transfer_reported_at', v_row.transfer_reported_at,
    'already_confirmed', false
  );
end;
$$;

grant execute on function public.confirm_deposit_transfer(uuid) to authenticated;

-- ───────── 7. Estado público enriquecido (página /confirmacion y /pago) ─────────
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
    'expires_at', a.expires_at,
    'date', a.date,
    'start_time', a.start_time,
    'end_time', a.end_time,
    'cancel_token', a.cancel_token,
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

-- ───────── 8. No vencer holds ya informados por transferencia ─────────
create or replace function public.expire_pending_appointments()
returns int language sql security definer set search_path = public as $$
  with u as (
    update public.appointments set status = 'cancelled'
     where status = 'pending_payment'
       and expires_at is not null
       and expires_at <= now()
       and transfer_reported_at is null
    returning 1)
  select count(*)::int from u;
$$;

revoke all on function public.expire_pending_appointments() from public, anon, authenticated;

-- ───────── 9. Busy slots: transferencias informadas siguen ocupando ─────────
drop function if exists public.get_busy_slots(uuid, date, date);

create function public.get_busy_slots(p_tenant_id uuid, p_from date, p_to date)
returns table (
  station_id uuid,
  date date,
  start_time time,
  end_time time,
  status text,
  expires_at timestamptz,
  transfer_reported_at timestamptz
)
language sql stable security definer set search_path = public as $$
  select a.station_id, a.date, a.start_time, a.end_time, a.status, a.expires_at, a.transfer_reported_at
  from public.appointments a
  where a.tenant_id = p_tenant_id
    and a.date between p_from and least(p_to, p_from + 62)
    and a.status <> 'cancelled'
    and not (
      a.status = 'pending_payment'
      and a.expires_at is not null
      and a.expires_at <= now()
      and a.transfer_reported_at is null
    );
$$;

grant execute on function public.get_busy_slots(uuid, date, date) to anon, authenticated;
