-- =====================================================================
-- Turnero SaaS · Campos de cliente configurables + custom fields
-- =====================================================================

alter table public.appointments
  add column if not exists custom_fields jsonb not null default '{}'::jsonb;

create table if not exists public.client_form_fields (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  field_key text not null,
  label text not null,
  field_type text not null check (field_type in ('text', 'select', 'boolean')),
  required boolean not null default false,
  options jsonb not null default '[]'::jsonb,
  sort_order int not null default 0,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  unique (tenant_id, field_key),
  check (char_length(field_key) between 2 and 40),
  check (field_key ~ '^[a-z][a-z0-9_]*$'),
  check (char_length(label) between 1 and 80)
);

create index if not exists idx_client_form_fields_tenant
  on public.client_form_fields (tenant_id, sort_order);

alter table public.client_form_fields enable row level security;

drop policy if exists "Owner manage client form fields" on public.client_form_fields;
create policy "Owner manage client form fields" on public.client_form_fields for all
  using (tenant_id in (select id from public.tenants where user_id = auth.uid()))
  with check (tenant_id in (select id from public.tenants where user_id = auth.uid()));

drop policy if exists "Staff read client form fields" on public.client_form_fields;
create policy "Staff read client form fields" on public.client_form_fields for select
  using (public.is_tenant_member(tenant_id));

drop policy if exists "Public read active client form fields" on public.client_form_fields;
create policy "Public read active client form fields" on public.client_form_fields for select
  using (
    is_active
    and tenant_id in (select id from public.tenants where subscription_status = 'active')
  );

-- Validación compartida de custom fields
create or replace function public.validate_custom_fields(p_tenant_id uuid, p_fields jsonb)
returns jsonb
language plpgsql stable set search_path = public as $$
declare
  v_def record;
  v_raw text;
  v_out jsonb := '{}'::jsonb;
  v_opts text[];
  v_ok boolean;
begin
  if p_fields is null or jsonb_typeof(p_fields) <> 'object' then
    p_fields := '{}'::jsonb;
  end if;

  for v_def in
    select * from public.client_form_fields
     where tenant_id = p_tenant_id and is_active
     order by sort_order, created_at
  loop
    v_raw := nullif(btrim(coalesce(p_fields ->> v_def.field_key, '')), '');

    if v_def.field_type = 'boolean' then
      if p_fields ? v_def.field_key and jsonb_typeof(p_fields -> v_def.field_key) = 'boolean' then
        v_out := v_out || jsonb_build_object(v_def.field_key, (p_fields ->> v_def.field_key)::boolean);
      elsif lower(coalesce(v_raw, '')) in ('true', '1', 'si', 'sí', 'yes') then
        v_out := v_out || jsonb_build_object(v_def.field_key, true);
      elsif lower(coalesce(v_raw, '')) in ('false', '0', 'no') then
        v_out := v_out || jsonb_build_object(v_def.field_key, false);
      elsif v_def.required then
        raise exception 'invalid_custom_field:%', v_def.field_key;
      end if;
      continue;
    end if;

    if v_raw is null then
      if v_def.required then
        raise exception 'invalid_custom_field:%', v_def.field_key;
      end if;
      continue;
    end if;

    if char_length(v_raw) > 500 then
      raise exception 'invalid_custom_field:%', v_def.field_key;
    end if;

    if v_def.field_type = 'select' then
      select array_agg(x) into v_opts
        from jsonb_array_elements_text(coalesce(v_def.options, '[]'::jsonb)) as t(x);
      v_ok := coalesce(v_raw = any (v_opts), false);
      if not v_ok then
        raise exception 'invalid_custom_field:%', v_def.field_key;
      end if;
    end if;

    v_out := v_out || jsonb_build_object(v_def.field_key, v_raw);
  end loop;

  return v_out;
end;
$$;

drop function if exists public.create_public_booking(uuid, uuid, uuid, date, time, text, text, text);
drop function if exists public.create_manual_booking(uuid, uuid, date, time, text, text, text);

create or replace function public.create_public_booking(
  p_tenant_id uuid,
  p_service_id uuid,
  p_station_id uuid,
  p_date date,
  p_start_time time,
  p_client_name text,
  p_client_phone text,
  p_client_email text default null,
  p_custom_fields jsonb default '{}'::jsonb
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
          (tenant_id, station_id, service_id, client_name, client_phone, client_email, custom_fields, date,
           start_time, end_time, status, payment_status, deposit_amount, expires_at, cancel_token)
        values
          (p_tenant_id, v_station.id, p_service_id, v_name, v_phone, v_email, v_custom, p_date,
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
    'custom_fields', v_custom,
    'status', v_status,
    'payment_status', v_pay,
    'deposit_amount', v_amount,
    'expires_at', v_expires
  );
end;
$$;

grant execute on function public.create_public_booking(uuid, uuid, uuid, date, time, text, text, text, jsonb) to anon, authenticated;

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

  update public.appointments set status = 'cancelled'
   where tenant_id = v_tenant_id and status = 'pending_payment'
     and expires_at is not null and expires_at <= now();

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
