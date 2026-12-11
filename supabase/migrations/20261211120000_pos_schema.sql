-- =====================================================================
-- Niva unify: POS schema (from ventas-app migrations 001-025)
-- Applied into Turneros Supabase project as shared Niva DB.
-- =====================================================================
create extension if not exists "pgcrypto";


-- >>> BEGIN 001_init.sql
-- Punto de venta: productos, ventas e ítems.
-- Pegá este archivo en Supabase → SQL Editor → Run.

create extension if not exists "pgcrypto";

create table if not exists public.products (
  id uuid primary key default gen_random_uuid(),
  barcode text not null,
  name text not null,
  category text not null default 'General',
  price numeric(12, 2) not null check (price >= 0),
  stock integer not null default 0 check (stock >= 0),
  low_stock_threshold integer not null default 5 check (low_stock_threshold >= 0),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint products_barcode_unique unique (barcode),
  constraint products_barcode_not_blank check (length(trim(barcode)) > 0),
  constraint products_name_not_blank check (length(trim(name)) > 0)
);

create table if not exists public.sales (
  id uuid primary key default gen_random_uuid(),
  number bigserial,
  created_at timestamptz not null default now(),
  total numeric(12, 2) not null check (total >= 0),
  payment_method text not null
    check (payment_method in ('efectivo', 'debito', 'credito', 'transferencia')),
  amount_received numeric(12, 2),
  change_amount numeric(12, 2),
  constraint sales_number_unique unique (number)
);

create table if not exists public.sale_items (
  id uuid primary key default gen_random_uuid(),
  sale_id uuid not null references public.sales (id) on delete cascade,
  product_id uuid references public.products (id) on delete set null,
  barcode text not null,
  name text not null,
  unit_price numeric(12, 2) not null check (unit_price >= 0),
  quantity integer not null check (quantity > 0)
);

create index if not exists sale_items_sale_id_idx on public.sale_items (sale_id);
create index if not exists products_barcode_idx on public.products (barcode);
create index if not exists sales_created_at_idx on public.sales (created_at desc);

create or replace function public.set_updated_at()
returns trigger
language plpgsql
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

drop trigger if exists products_set_updated_at on public.products;
create trigger products_set_updated_at
before update on public.products
for each row
execute function public.set_updated_at();

-- Cobro atómico: valida stock, descuenta e inserta ticket + ítems.
create or replace function public.checkout_sale(
  p_items jsonb,
  p_payment_method text,
  p_amount_received numeric default null
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_item jsonb;
  v_product public.products%rowtype;
  v_quantity integer;
  v_total numeric(12, 2) := 0;
  v_change numeric(12, 2);
  v_sale public.sales%rowtype;
  v_items jsonb := '[]'::jsonb;
begin
  if p_payment_method not in ('efectivo', 'debito', 'credito', 'transferencia') then
    raise exception 'Medio de pago inválido';
  end if;

  if p_items is null or jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) = 0 then
    raise exception 'El ticket está vacío';
  end if;

  for v_item in select * from jsonb_array_elements(p_items)
  loop
    v_quantity := (v_item ->> 'quantity')::integer;
    if v_quantity is null or v_quantity <= 0 then
      raise exception 'Cantidad inválida';
    end if;

    select * into v_product
    from public.products
    where id = (v_item ->> 'product_id')::uuid
    for update;

    if not found then
      raise exception 'Hay un producto del ticket que ya no está en el catálogo';
    end if;

    if v_product.stock < v_quantity then
      raise exception 'No alcanza el stock de %', v_product.name;
    end if;

    update public.products
    set stock = stock - v_quantity
    where id = v_product.id;

    v_total := v_total + round(v_product.price * v_quantity, 2);
    v_items := v_items || jsonb_build_array(
      jsonb_build_object(
        'product_id', v_product.id,
        'barcode', v_product.barcode,
        'name', v_product.name,
        'unit_price', v_product.price,
        'quantity', v_quantity
      )
    );
  end loop;

  v_total := round(v_total, 2);

  if p_payment_method = 'efectivo' then
    if p_amount_received is null or p_amount_received < v_total then
      raise exception 'El monto recibido no alcanza';
    end if;
    v_change := round(p_amount_received - v_total, 2);
  else
    p_amount_received := null;
    v_change := null;
  end if;

  insert into public.sales (total, payment_method, amount_received, change_amount)
  values (v_total, p_payment_method, p_amount_received, v_change)
  returning * into v_sale;

  insert into public.sale_items (sale_id, product_id, barcode, name, unit_price, quantity)
  select
    v_sale.id,
    (item ->> 'product_id')::uuid,
    item ->> 'barcode',
    item ->> 'name',
    (item ->> 'unit_price')::numeric,
    (item ->> 'quantity')::integer
  from jsonb_array_elements(v_items) as item;

  return jsonb_build_object(
    'id', v_sale.id,
    'number', v_sale.number,
    'created_at', v_sale.created_at,
    'total', v_sale.total,
    'payment_method', v_sale.payment_method,
    'amount_received', v_sale.amount_received,
    'change_amount', v_sale.change_amount,
    'items', v_items
  );
end;
$$;

revoke all on function public.checkout_sale(jsonb, text, numeric) from public;
grant execute on function public.checkout_sale(jsonb, text, numeric) to anon, authenticated;

-- Políticas abiertas para el MVP de una sola caja.
-- Después conviene autenticación por usuario/local.
alter table public.products enable row level security;
alter table public.sales enable row level security;
alter table public.sale_items enable row level security;

drop policy if exists products_all on public.products;
create policy products_all on public.products
  for all to anon, authenticated
  using (true)
  with check (true);

drop policy if exists sales_all on public.sales;
create policy sales_all on public.sales
  for all to anon, authenticated
  using (true)
  with check (true);

drop policy if exists sale_items_all on public.sale_items;
create policy sale_items_all on public.sale_items
  for all to anon, authenticated
  using (true)
  with check (true);

grant usage on schema public to anon, authenticated;
grant select, insert, update, delete on public.products to anon, authenticated;
grant select, insert, update, delete on public.sales to anon, authenticated;
grant select, insert, update, delete on public.sale_items to anon, authenticated;
grant usage, select on all sequences in schema public to anon, authenticated;

-- <<< END 001_init.sql

-- >>> BEGIN 002_settings.sql
-- Configuración del punto de venta (una sola fila).
-- Pegá este archivo en Supabase → SQL Editor → Run.

create table if not exists public.pos_settings (
  id text primary key default 'main' check (id = 'main'),
  data jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now()
);

create or replace function public.set_pos_settings_updated_at()
returns trigger
language plpgsql
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

drop trigger if exists pos_settings_set_updated_at on public.pos_settings;
create trigger pos_settings_set_updated_at
before update on public.pos_settings
for each row
execute function public.set_pos_settings_updated_at();

insert into public.pos_settings (id, data)
values (
  'main',
  jsonb_build_object(
    'businessName', 'Ventas',
    'tagline', 'Punto de venta',
    'lowStockThreshold', 5,
    'receiptFooter', 'Comprobante interno, no fiscal',
    'enabledPayments', jsonb_build_array('efectivo', 'debito', 'credito', 'transferencia'),
    'showScanHints', true
  )
)
on conflict (id) do nothing;

alter table public.pos_settings enable row level security;

drop policy if exists pos_settings_all on public.pos_settings;
create policy pos_settings_all on public.pos_settings
  for all to anon, authenticated
  using (true)
  with check (true);

grant select, insert, update, delete on public.pos_settings to anon, authenticated;

-- <<< END 002_settings.sql

-- >>> BEGIN 003_product_low_stock.sql
-- Umbral de stock bajo por producto.
-- Pegá este archivo en Supabase → SQL Editor → Run.

alter table public.products
  add column if not exists low_stock_threshold integer;

update public.products
set low_stock_threshold = 5
where low_stock_threshold is null;

alter table public.products
  alter column low_stock_threshold set default 5;

alter table public.products
  alter column low_stock_threshold set not null;

do $$
begin
  if not exists (
    select 1
    from pg_constraint
    where conname = 'products_low_stock_threshold_check'
  ) then
    alter table public.products
      add constraint products_low_stock_threshold_check
      check (low_stock_threshold >= 0);
  end if;
end $$;

-- <<< END 003_product_low_stock.sql

-- >>> BEGIN 004_staff_auth.sql
-- Usuarios del punto de venta: PIN + roles (admin / cajero) y sesiones.
-- Pegá este archivo en Supabase → SQL Editor → Run.

create extension if not exists "pgcrypto" with schema extensions;

do $$
begin
  if not exists (select 1 from pg_type where typname = 'staff_role') then
    create type public.staff_role as enum ('admin', 'cajero');
  end if;
end $$;

create table if not exists public.staff (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  role public.staff_role not null default 'cajero',
  pin_hash text not null,
  active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint staff_name_not_blank check (length(trim(name)) > 0),
  constraint staff_name_unique unique (name)
);

create table if not exists public.staff_sessions (
  token uuid primary key default gen_random_uuid(),
  staff_id uuid not null references public.staff (id) on delete cascade,
  expires_at timestamptz not null,
  created_at timestamptz not null default now()
);

create index if not exists staff_sessions_staff_id_idx on public.staff_sessions (staff_id);
create index if not exists staff_sessions_expires_at_idx on public.staff_sessions (expires_at);
create index if not exists staff_active_name_idx on public.staff (active, name);

drop trigger if exists staff_set_updated_at on public.staff;
create trigger staff_set_updated_at
before update on public.staff
for each row
execute function public.set_updated_at();

-- Helpers de sesión (leen el header x-staff-session enviado por el cliente).
create or replace function public.staff_session_token()
returns uuid
language plpgsql
stable
as $$
declare
  v_raw text;
  v_token uuid;
begin
  begin
    v_raw := nullif(
      trim(both '"' from coalesce(
        current_setting('request.headers', true)::json ->> 'x-staff-session',
        ''
      )),
      ''
    );
  exception
    when others then
      return null;
  end;

  if v_raw is null then
    return null;
  end if;

  begin
    v_token := v_raw::uuid;
  exception
    when others then
      return null;
  end;

  return v_token;
end;
$$;

create or replace function public.current_staff_id()
returns uuid
language sql
stable
security definer
set search_path = public
as $$
  select s.id
  from public.staff_sessions sess
  join public.staff s on s.id = sess.staff_id
  where sess.token = public.staff_session_token()
    and sess.expires_at > now()
    and s.active
  limit 1;
$$;

create or replace function public.current_staff_role()
returns public.staff_role
language sql
stable
security definer
set search_path = public
as $$
  select s.role
  from public.staff_sessions sess
  join public.staff s on s.id = sess.staff_id
  where sess.token = public.staff_session_token()
    and sess.expires_at > now()
    and s.active
  limit 1;
$$;

create or replace function public.require_staff()
returns uuid
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_id uuid;
begin
  v_id := public.current_staff_id();
  if v_id is null then
    raise exception 'Tenés que iniciar sesión';
  end if;
  return v_id;
end;
$$;

create or replace function public.require_admin()
returns uuid
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_id uuid;
  v_role public.staff_role;
begin
  v_id := public.current_staff_id();
  v_role := public.current_staff_role();
  if v_id is null then
    raise exception 'Tenés que iniciar sesión';
  end if;
  if v_role is distinct from 'admin' then
    raise exception 'Solo un administrador puede hacer eso';
  end if;
  return v_id;
end;
$$;

create or replace function public.validate_staff_pin(p_pin text)
returns void
language plpgsql
immutable
as $$
begin
  if p_pin is null or p_pin !~ '^\d{4,6}$' then
    raise exception 'El PIN tiene que tener entre 4 y 6 dígitos';
  end if;
end;
$$;

create or replace function public.hash_staff_pin(p_pin text)
returns text
language plpgsql
security definer
set search_path = public, extensions
as $$
begin
  perform public.validate_staff_pin(p_pin);
  return extensions.crypt(p_pin, extensions.gen_salt('bf'));
end;
$$;

-- Bootstrap: solo si todavía no hay usuarios.
create or replace function public.create_first_admin(p_name text, p_pin text)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_name text;
  v_staff public.staff;
  v_token uuid;
  v_expires timestamptz := now() + interval '12 hours';
begin
  if exists (select 1 from public.staff) then
    raise exception 'Ya hay usuarios. Iniciá sesión con un administrador.';
  end if;

  v_name := trim(p_name);
  if v_name = '' or length(v_name) > 60 then
    raise exception 'Ingresá un nombre válido';
  end if;
  perform public.validate_staff_pin(p_pin);

  insert into public.staff (name, role, pin_hash, active)
  values (v_name, 'admin', public.hash_staff_pin(p_pin), true)
  returning * into v_staff;

  insert into public.staff_sessions (staff_id, expires_at)
  values (v_staff.id, v_expires)
  returning token into v_token;

  return jsonb_build_object(
    'token', v_token,
    'expires_at', v_expires,
    'staff', jsonb_build_object(
      'id', v_staff.id,
      'name', v_staff.name,
      'role', v_staff.role
    )
  );
end;
$$;

create or replace function public.list_staff_for_login()
returns jsonb
language sql
security definer
set search_path = public
as $$
  select coalesce(
    jsonb_agg(
      jsonb_build_object(
        'id', s.id,
        'name', s.name,
        'role', s.role
      )
      order by s.name
    ),
    '[]'::jsonb
  )
  from public.staff s
  where s.active;
$$;

create or replace function public.staff_login(p_staff_id uuid, p_pin text)
returns jsonb
language plpgsql
security definer
set search_path = public, extensions
as $$
declare
  v_staff public.staff;
  v_token uuid;
  v_expires timestamptz := now() + interval '12 hours';
begin
  perform public.validate_staff_pin(p_pin);

  select * into v_staff
  from public.staff
  where id = p_staff_id and active;

  if v_staff.id is null then
    raise exception 'Usuario no encontrado';
  end if;

  if v_staff.pin_hash is distinct from extensions.crypt(p_pin, v_staff.pin_hash) then
    raise exception 'PIN incorrecto';
  end if;

  delete from public.staff_sessions
  where staff_id = v_staff.id
     or expires_at <= now();

  insert into public.staff_sessions (staff_id, expires_at)
  values (v_staff.id, v_expires)
  returning token into v_token;

  return jsonb_build_object(
    'token', v_token,
    'expires_at', v_expires,
    'staff', jsonb_build_object(
      'id', v_staff.id,
      'name', v_staff.name,
      'role', v_staff.role
    )
  );
end;
$$;

create or replace function public.staff_logout()
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_token uuid := public.staff_session_token();
begin
  if v_token is null then
    return;
  end if;
  delete from public.staff_sessions where token = v_token;
end;
$$;

create or replace function public.staff_me()
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_id uuid;
  v_name text;
  v_role public.staff_role;
  v_token uuid := public.staff_session_token();
  v_expires timestamptz;
begin
  if v_token is null then
    return null;
  end if;

  select s.id, s.name, s.role, sess.expires_at
  into v_id, v_name, v_role, v_expires
  from public.staff_sessions sess
  join public.staff s on s.id = sess.staff_id
  where sess.token = v_token
    and sess.expires_at > now()
    and s.active;

  if v_id is null then
    delete from public.staff_sessions where token = v_token;
    return null;
  end if;

  return jsonb_build_object(
    'token', v_token,
    'expires_at', v_expires,
    'staff', jsonb_build_object(
      'id', v_id,
      'name', v_name,
      'role', v_role
    )
  );
end;
$$;

create or replace function public.staff_list_admin()
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
begin
  perform public.require_admin();
  return coalesce(
    (
      select jsonb_agg(
        jsonb_build_object(
          'id', s.id,
          'name', s.name,
          'role', s.role,
          'active', s.active,
          'created_at', s.created_at
        )
        order by s.name
      )
      from public.staff s
    ),
    '[]'::jsonb
  );
end;
$$;

create or replace function public.staff_upsert(
  p_id uuid,
  p_name text,
  p_role text,
  p_pin text,
  p_active boolean
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_name text;
  v_role public.staff_role;
  v_staff public.staff;
  v_admin_count integer;
begin
  perform public.require_admin();
  v_name := trim(p_name);
  if v_name = '' or length(v_name) > 60 then
    raise exception 'Ingresá un nombre válido';
  end if;

  if p_role not in ('admin', 'cajero') then
    raise exception 'Rol inválido';
  end if;
  v_role := p_role::public.staff_role;

  if p_id is null then
    if p_pin is null then
      raise exception 'Ingresá un PIN para el usuario nuevo';
    end if;
    perform public.validate_staff_pin(p_pin);
    insert into public.staff (name, role, pin_hash, active)
    values (v_name, v_role, public.hash_staff_pin(p_pin), coalesce(p_active, true))
    returning * into v_staff;
  else
    select * into v_staff from public.staff where id = p_id;
    if v_staff.id is null then
      raise exception 'Usuario no encontrado';
    end if;

    if v_staff.role = 'admin' and (v_role = 'cajero' or coalesce(p_active, true) = false) then
      select count(*) into v_admin_count
      from public.staff
      where role = 'admin' and active and id <> p_id;
      if v_admin_count = 0 then
        raise exception 'Tiene que quedar al menos un administrador activo';
      end if;
    end if;

    if p_pin is not null and length(trim(p_pin)) > 0 then
      perform public.validate_staff_pin(p_pin);
      update public.staff
      set
        name = v_name,
        role = v_role,
        active = coalesce(p_active, active),
        pin_hash = public.hash_staff_pin(p_pin),
        updated_at = now()
      where id = p_id
      returning * into v_staff;
    else
      update public.staff
      set
        name = v_name,
        role = v_role,
        active = coalesce(p_active, active),
        updated_at = now()
      where id = p_id
      returning * into v_staff;
    end if;

    if coalesce(p_active, true) = false then
      delete from public.staff_sessions where staff_id = p_id;
    end if;
  end if;

  return jsonb_build_object(
    'id', v_staff.id,
    'name', v_staff.name,
    'role', v_staff.role,
    'active', v_staff.active,
    'created_at', v_staff.created_at
  );
end;
$$;

-- checkout_sale exige sesión iniciada.
create or replace function public.checkout_sale(
  p_items jsonb,
  p_payment_method text,
  p_amount_received numeric default null
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_staff_id uuid;
  v_item jsonb;
  v_product public.products%rowtype;
  v_quantity integer;
  v_total numeric(12, 2) := 0;
  v_change numeric(12, 2);
  v_sale public.sales%rowtype;
  v_items jsonb := '[]'::jsonb;
begin
  v_staff_id := public.require_staff();

  if p_payment_method not in ('efectivo', 'debito', 'credito', 'transferencia') then
    raise exception 'Medio de pago inválido';
  end if;

  if p_items is null or jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) = 0 then
    raise exception 'El ticket está vacío';
  end if;

  for v_item in select * from jsonb_array_elements(p_items)
  loop
    v_quantity := (v_item ->> 'quantity')::integer;
    if v_quantity is null or v_quantity <= 0 then
      raise exception 'Cantidad inválida';
    end if;

    select * into v_product
    from public.products
    where id = (v_item ->> 'product_id')::uuid
    for update;

    if not found then
      raise exception 'Hay un producto del ticket que ya no está en el catálogo';
    end if;

    if v_product.stock < v_quantity then
      raise exception 'No alcanza el stock de %', v_product.name;
    end if;

    update public.products
    set stock = stock - v_quantity
    where id = v_product.id;

    v_total := v_total + round(v_product.price * v_quantity, 2);
    v_items := v_items || jsonb_build_array(
      jsonb_build_object(
        'product_id', v_product.id,
        'barcode', v_product.barcode,
        'name', v_product.name,
        'unit_price', v_product.price,
        'quantity', v_quantity
      )
    );
  end loop;

  v_total := round(v_total, 2);

  if p_payment_method = 'efectivo' then
    if p_amount_received is null or p_amount_received < v_total then
      raise exception 'El monto recibido no alcanza';
    end if;
    v_change := round(p_amount_received - v_total, 2);
  else
    p_amount_received := null;
    v_change := null;
  end if;

  insert into public.sales (total, payment_method, amount_received, change_amount)
  values (v_total, p_payment_method, p_amount_received, v_change)
  returning * into v_sale;

  insert into public.sale_items (sale_id, product_id, barcode, name, unit_price, quantity)
  select
    v_sale.id,
    (item ->> 'product_id')::uuid,
    item ->> 'barcode',
    item ->> 'name',
    (item ->> 'unit_price')::numeric,
    (item ->> 'quantity')::integer
  from jsonb_array_elements(v_items) as item;

  return jsonb_build_object(
    'id', v_sale.id,
    'number', v_sale.number,
    'created_at', v_sale.created_at,
    'total', v_sale.total,
    'payment_method', v_sale.payment_method,
    'amount_received', v_sale.amount_received,
    'change_amount', v_sale.change_amount,
    'items', v_items,
    'staff_id', v_staff_id
  );
end;
$$;

-- RLS: cerrar acceso anónimo abierto del MVP.
alter table public.staff enable row level security;
alter table public.staff_sessions enable row level security;
alter table public.products enable row level security;
alter table public.sales enable row level security;
alter table public.sale_items enable row level security;
alter table public.pos_settings enable row level security;

drop policy if exists staff_deny_all on public.staff;
create policy staff_deny_all on public.staff
  for all to anon, authenticated
  using (false)
  with check (false);

drop policy if exists staff_sessions_deny_all on public.staff_sessions;
create policy staff_sessions_deny_all on public.staff_sessions
  for all to anon, authenticated
  using (false)
  with check (false);

drop policy if exists products_all on public.products;
drop policy if exists products_select on public.products;
drop policy if exists products_write on public.products;

create policy products_select on public.products
  for select to anon, authenticated
  using (public.current_staff_id() is not null);

create policy products_write on public.products
  for all to anon, authenticated
  using (public.current_staff_role() = 'admin')
  with check (public.current_staff_role() = 'admin');

drop policy if exists sales_all on public.sales;
drop policy if exists sales_select on public.sales;
drop policy if exists sales_insert on public.sales;

create policy sales_select on public.sales
  for select to anon, authenticated
  using (public.current_staff_id() is not null);

create policy sales_insert on public.sales
  for insert to anon, authenticated
  with check (public.current_staff_id() is not null);

drop policy if exists sale_items_all on public.sale_items;
drop policy if exists sale_items_select on public.sale_items;
drop policy if exists sale_items_insert on public.sale_items;

create policy sale_items_select on public.sale_items
  for select to anon, authenticated
  using (public.current_staff_id() is not null);

create policy sale_items_insert on public.sale_items
  for insert to anon, authenticated
  with check (public.current_staff_id() is not null);

drop policy if exists pos_settings_all on public.pos_settings;
drop policy if exists pos_settings_select on public.pos_settings;
drop policy if exists pos_settings_write on public.pos_settings;

create policy pos_settings_select on public.pos_settings
  for select to anon, authenticated
  using (public.current_staff_id() is not null);

create policy pos_settings_write on public.pos_settings
  for all to anon, authenticated
  using (public.current_staff_role() = 'admin')
  with check (public.current_staff_role() = 'admin');

revoke all on function public.create_first_admin(text, text) from public;
revoke all on function public.list_staff_for_login() from public;
revoke all on function public.staff_login(uuid, text) from public;
revoke all on function public.staff_logout() from public;
revoke all on function public.staff_me() from public;
revoke all on function public.staff_list_admin() from public;
revoke all on function public.staff_upsert(uuid, text, text, text, boolean) from public;
revoke all on function public.checkout_sale(jsonb, text, numeric) from public;

grant execute on function public.create_first_admin(text, text) to anon, authenticated;
grant execute on function public.list_staff_for_login() to anon, authenticated;
grant execute on function public.staff_login(uuid, text) to anon, authenticated;
grant execute on function public.staff_logout() to anon, authenticated;
grant execute on function public.staff_me() to anon, authenticated;
grant execute on function public.staff_list_admin() to anon, authenticated;
grant execute on function public.staff_upsert(uuid, text, text, text, boolean) to anon, authenticated;
grant execute on function public.checkout_sale(jsonb, text, numeric) to anon, authenticated;

grant select, insert, update, delete on public.products to anon, authenticated;
grant select, insert on public.sales to anon, authenticated;
grant select, insert on public.sale_items to anon, authenticated;
grant select, insert, update, delete on public.pos_settings to anon, authenticated;

-- <<< END 004_staff_auth.sql

-- >>> BEGIN 004b_fix_pgcrypto.sql
-- Parche: pgcrypto vive en schema extensions (Supabase).
-- Si ya corriste 004_staff_auth.sql y falla gen_salt, ejecutá solo este archivo.

create extension if not exists "pgcrypto" with schema extensions;

create or replace function public.hash_staff_pin(p_pin text)
returns text
language plpgsql
security definer
set search_path = public, extensions
as $$
begin
  perform public.validate_staff_pin(p_pin);
  return extensions.crypt(p_pin, extensions.gen_salt('bf'));
end;
$$;

create or replace function public.staff_login(p_staff_id uuid, p_pin text)
returns jsonb
language plpgsql
security definer
set search_path = public, extensions
as $$
declare
  v_staff public.staff;
  v_token uuid;
  v_expires timestamptz := now() + interval '12 hours';
begin
  perform public.validate_staff_pin(p_pin);

  select * into v_staff
  from public.staff
  where id = p_staff_id and active;

  if v_staff.id is null then
    raise exception 'Usuario no encontrado';
  end if;

  if v_staff.pin_hash is distinct from extensions.crypt(p_pin, v_staff.pin_hash) then
    raise exception 'PIN incorrecto';
  end if;

  delete from public.staff_sessions
  where staff_id = v_staff.id
     or expires_at <= now();

  insert into public.staff_sessions (staff_id, expires_at)
  values (v_staff.id, v_expires)
  returning token into v_token;

  return jsonb_build_object(
    'token', v_token,
    'expires_at', v_expires,
    'staff', jsonb_build_object(
      'id', v_staff.id,
      'name', v_staff.name,
      'role', v_staff.role
    )
  );
end;
$$;

-- <<< END 004b_fix_pgcrypto.sql

-- >>> BEGIN 005_cash_shifts.sql
-- Turnos de caja: apertura, cobros del turno y cierre con diferencia.
-- Pegá este archivo en Supabase → SQL Editor → Run.

alter table public.sales
  add column if not exists shift_id uuid;

create table if not exists public.cash_shifts (
  id uuid primary key default gen_random_uuid(),
  opened_by uuid not null references public.staff (id),
  closed_by uuid references public.staff (id),
  opened_at timestamptz not null default now(),
  closed_at timestamptz,
  opening_cash numeric(12, 2) not null check (opening_cash >= 0),
  closing_cash numeric(12, 2) check (closing_cash is null or closing_cash >= 0),
  expected_cash numeric(12, 2),
  cash_difference numeric(12, 2),
  notes text,
  status text not null default 'open' check (status in ('open', 'closed')),
  constraint cash_shifts_closed_fields check (
    (status = 'open' and closed_at is null and closing_cash is null and closed_by is null)
    or
    (status = 'closed' and closed_at is not null and closing_cash is not null and closed_by is not null
      and expected_cash is not null and cash_difference is not null)
  )
);

create unique index if not exists cash_shifts_one_open_idx
  on public.cash_shifts (status)
  where status = 'open';

create index if not exists cash_shifts_opened_at_idx on public.cash_shifts (opened_at desc);
create index if not exists sales_shift_id_idx on public.sales (shift_id);

do $$
begin
  if not exists (
    select 1 from pg_constraint where conname = 'sales_shift_id_fkey'
  ) then
    alter table public.sales
      add constraint sales_shift_id_fkey
      foreign key (shift_id) references public.cash_shifts (id);
  end if;
end $$;

alter table public.cash_shifts enable row level security;

drop policy if exists cash_shifts_select on public.cash_shifts;
create policy cash_shifts_select on public.cash_shifts
  for select to anon, authenticated
  using (public.current_staff_id() is not null);

drop policy if exists cash_shifts_write on public.cash_shifts;
create policy cash_shifts_write on public.cash_shifts
  for all to anon, authenticated
  using (false)
  with check (false);

grant select on public.cash_shifts to anon, authenticated;

create or replace function public.shift_totals(p_shift_id uuid)
returns jsonb
language sql
stable
security definer
set search_path = public
as $$
  select jsonb_build_object(
    'sales_count', count(*)::integer,
    'sales_total', coalesce(round(sum(s.total), 2), 0),
    'efectivo', coalesce(round(sum(s.total) filter (where s.payment_method = 'efectivo'), 2), 0),
    'debito', coalesce(round(sum(s.total) filter (where s.payment_method = 'debito'), 2), 0),
    'credito', coalesce(round(sum(s.total) filter (where s.payment_method = 'credito'), 2), 0),
    'transferencia', coalesce(round(sum(s.total) filter (where s.payment_method = 'transferencia'), 2), 0)
  )
  from public.sales s
  where s.shift_id = p_shift_id;
$$;

create or replace function public.shift_payload(p_shift public.cash_shifts)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_totals jsonb;
  v_opened_name text;
  v_closed_name text;
  v_expected numeric(12, 2);
begin
  v_totals := public.shift_totals(p_shift.id);
  select name into v_opened_name from public.staff where id = p_shift.opened_by;
  select name into v_closed_name from public.staff where id = p_shift.closed_by;

  if p_shift.status = 'open' then
    v_expected := round(p_shift.opening_cash + coalesce((v_totals ->> 'efectivo')::numeric, 0), 2);
  else
    v_expected := p_shift.expected_cash;
  end if;

  return jsonb_build_object(
    'id', p_shift.id,
    'status', p_shift.status,
    'opened_at', p_shift.opened_at,
    'closed_at', p_shift.closed_at,
    'opening_cash', p_shift.opening_cash,
    'closing_cash', p_shift.closing_cash,
    'expected_cash', v_expected,
    'cash_difference', p_shift.cash_difference,
    'notes', p_shift.notes,
    'opened_by', jsonb_build_object('id', p_shift.opened_by, 'name', coalesce(v_opened_name, '')),
    'closed_by', case
      when p_shift.closed_by is null then null
      else jsonb_build_object('id', p_shift.closed_by, 'name', coalesce(v_closed_name, ''))
    end,
    'totals', v_totals
  );
end;
$$;

create or replace function public.shift_current()
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_shift public.cash_shifts;
begin
  perform public.require_staff();

  select * into v_shift
  from public.cash_shifts
  where status = 'open'
  order by opened_at desc
  limit 1;

  if v_shift.id is null then
    return null;
  end if;

  return public.shift_payload(v_shift);
end;
$$;

create or replace function public.shift_open(p_opening_cash numeric)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_staff_id uuid;
  v_shift public.cash_shifts;
begin
  v_staff_id := public.require_staff();

  if p_opening_cash is null or p_opening_cash < 0 then
    raise exception 'Ingresá el efectivo inicial (0 o más)';
  end if;

  if exists (select 1 from public.cash_shifts where status = 'open') then
    raise exception 'Ya hay una caja abierta';
  end if;

  insert into public.cash_shifts (opened_by, opening_cash, status)
  values (v_staff_id, round(p_opening_cash, 2), 'open')
  returning * into v_shift;

  return public.shift_payload(v_shift);
end;
$$;

create or replace function public.shift_close(p_closing_cash numeric, p_notes text default null)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_staff_id uuid;
  v_shift public.cash_shifts;
  v_totals jsonb;
  v_expected numeric(12, 2);
  v_difference numeric(12, 2);
  v_notes text;
begin
  v_staff_id := public.require_staff();

  if p_closing_cash is null or p_closing_cash < 0 then
    raise exception 'Ingresá el efectivo contado (0 o más)';
  end if;

  select * into v_shift
  from public.cash_shifts
  where status = 'open'
  for update;

  if v_shift.id is null then
    raise exception 'No hay una caja abierta';
  end if;

  v_totals := public.shift_totals(v_shift.id);
  v_expected := round(v_shift.opening_cash + coalesce((v_totals ->> 'efectivo')::numeric, 0), 2);
  v_difference := round(p_closing_cash - v_expected, 2);
  v_notes := nullif(trim(coalesce(p_notes, '')), '');

  update public.cash_shifts
  set
    status = 'closed',
    closed_at = now(),
    closed_by = v_staff_id,
    closing_cash = round(p_closing_cash, 2),
    expected_cash = v_expected,
    cash_difference = v_difference,
    notes = v_notes
  where id = v_shift.id
  returning * into v_shift;

  return public.shift_payload(v_shift);
end;
$$;

create or replace function public.shift_list(p_limit integer default 30)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_limit integer := greatest(1, least(coalesce(p_limit, 30), 100));
begin
  perform public.require_staff();

  return coalesce(
    (
      select jsonb_agg(payload order by opened_at desc)
      from (
        select public.shift_payload(cs.*) as payload, cs.opened_at
        from public.cash_shifts cs
        order by cs.opened_at desc
        limit v_limit
      ) listed
    ),
    '[]'::jsonb
  );
end;
$$;

-- Cobro exige caja abierta y guarda shift_id.
create or replace function public.checkout_sale(
  p_items jsonb,
  p_payment_method text,
  p_amount_received numeric default null
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_staff_id uuid;
  v_shift_id uuid;
  v_item jsonb;
  v_product public.products%rowtype;
  v_quantity integer;
  v_total numeric(12, 2) := 0;
  v_change numeric(12, 2);
  v_sale public.sales%rowtype;
  v_items jsonb := '[]'::jsonb;
begin
  v_staff_id := public.require_staff();

  select id into v_shift_id
  from public.cash_shifts
  where status = 'open'
  order by opened_at desc
  limit 1;

  if v_shift_id is null then
    raise exception 'Tenés que abrir la caja antes de cobrar';
  end if;

  if p_payment_method not in ('efectivo', 'debito', 'credito', 'transferencia') then
    raise exception 'Medio de pago inválido';
  end if;

  if p_items is null or jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) = 0 then
    raise exception 'El ticket está vacío';
  end if;

  for v_item in select * from jsonb_array_elements(p_items)
  loop
    v_quantity := (v_item ->> 'quantity')::integer;
    if v_quantity is null or v_quantity <= 0 then
      raise exception 'Cantidad inválida';
    end if;

    select * into v_product
    from public.products
    where id = (v_item ->> 'product_id')::uuid
    for update;

    if not found then
      raise exception 'Hay un producto del ticket que ya no está en el catálogo';
    end if;

    if v_product.stock < v_quantity then
      raise exception 'No alcanza el stock de %', v_product.name;
    end if;

    update public.products
    set stock = stock - v_quantity
    where id = v_product.id;

    v_total := v_total + round(v_product.price * v_quantity, 2);
    v_items := v_items || jsonb_build_array(
      jsonb_build_object(
        'product_id', v_product.id,
        'barcode', v_product.barcode,
        'name', v_product.name,
        'unit_price', v_product.price,
        'quantity', v_quantity
      )
    );
  end loop;

  v_total := round(v_total, 2);

  if p_payment_method = 'efectivo' then
    if p_amount_received is null or p_amount_received < v_total then
      raise exception 'El monto recibido no alcanza';
    end if;
    v_change := round(p_amount_received - v_total, 2);
  else
    p_amount_received := null;
    v_change := null;
  end if;

  insert into public.sales (total, payment_method, amount_received, change_amount, shift_id)
  values (v_total, p_payment_method, p_amount_received, v_change, v_shift_id)
  returning * into v_sale;

  insert into public.sale_items (sale_id, product_id, barcode, name, unit_price, quantity)
  select
    v_sale.id,
    (item ->> 'product_id')::uuid,
    item ->> 'barcode',
    item ->> 'name',
    (item ->> 'unit_price')::numeric,
    (item ->> 'quantity')::integer
  from jsonb_array_elements(v_items) as item;

  return jsonb_build_object(
    'id', v_sale.id,
    'number', v_sale.number,
    'created_at', v_sale.created_at,
    'total', v_sale.total,
    'payment_method', v_sale.payment_method,
    'amount_received', v_sale.amount_received,
    'change_amount', v_sale.change_amount,
    'shift_id', v_sale.shift_id,
    'items', v_items,
    'staff_id', v_staff_id
  );
end;
$$;

revoke all on function public.shift_current() from public;
revoke all on function public.shift_open(numeric) from public;
revoke all on function public.shift_close(numeric, text) from public;
revoke all on function public.shift_list(integer) from public;
revoke all on function public.checkout_sale(jsonb, text, numeric) from public;

grant execute on function public.shift_current() to anon, authenticated;
grant execute on function public.shift_open(numeric) to anon, authenticated;
grant execute on function public.shift_close(numeric, text) to anon, authenticated;
grant execute on function public.shift_list(integer) to anon, authenticated;
grant execute on function public.checkout_sale(jsonb, text, numeric) to anon, authenticated;

-- <<< END 005_cash_shifts.sql

-- >>> BEGIN 006_cash_shifts_setting.sql
-- Respeta pos_settings.cashShiftsEnabled al cobrar.
-- Pegá este archivo en Supabase → SQL Editor → Run.

create or replace function public.cash_shifts_required()
returns boolean
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_enabled boolean;
begin
  select coalesce((data ->> 'cashShiftsEnabled')::boolean, true)
  into v_enabled
  from public.pos_settings
  where id = 'main';

  return coalesce(v_enabled, true);
end;
$$;

create or replace function public.checkout_sale(
  p_items jsonb,
  p_payment_method text,
  p_amount_received numeric default null
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_staff_id uuid;
  v_shift_id uuid;
  v_item jsonb;
  v_product public.products%rowtype;
  v_quantity integer;
  v_total numeric(12, 2) := 0;
  v_change numeric(12, 2);
  v_sale public.sales%rowtype;
  v_items jsonb := '[]'::jsonb;
  v_require_shift boolean;
begin
  v_staff_id := public.require_staff();
  v_require_shift := public.cash_shifts_required();

  if v_require_shift then
    select id into v_shift_id
    from public.cash_shifts
    where status = 'open'
    order by opened_at desc
    limit 1;

    if v_shift_id is null then
      raise exception 'Tenés que abrir la caja antes de cobrar';
    end if;
  else
    v_shift_id := null;
  end if;

  if p_payment_method not in ('efectivo', 'debito', 'credito', 'transferencia') then
    raise exception 'Medio de pago inválido';
  end if;

  if p_items is null or jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) = 0 then
    raise exception 'El ticket está vacío';
  end if;

  for v_item in select * from jsonb_array_elements(p_items)
  loop
    v_quantity := (v_item ->> 'quantity')::integer;
    if v_quantity is null or v_quantity <= 0 then
      raise exception 'Cantidad inválida';
    end if;

    select * into v_product
    from public.products
    where id = (v_item ->> 'product_id')::uuid
    for update;

    if not found then
      raise exception 'Hay un producto del ticket que ya no está en el catálogo';
    end if;

    if v_product.stock < v_quantity then
      raise exception 'No alcanza el stock de %', v_product.name;
    end if;

    update public.products
    set stock = stock - v_quantity
    where id = v_product.id;

    v_total := v_total + round(v_product.price * v_quantity, 2);
    v_items := v_items || jsonb_build_array(
      jsonb_build_object(
        'product_id', v_product.id,
        'barcode', v_product.barcode,
        'name', v_product.name,
        'unit_price', v_product.price,
        'quantity', v_quantity
      )
    );
  end loop;

  v_total := round(v_total, 2);

  if p_payment_method = 'efectivo' then
    if p_amount_received is null or p_amount_received < v_total then
      raise exception 'El monto recibido no alcanza';
    end if;
    v_change := round(p_amount_received - v_total, 2);
  else
    p_amount_received := null;
    v_change := null;
  end if;

  insert into public.sales (total, payment_method, amount_received, change_amount, shift_id)
  values (v_total, p_payment_method, p_amount_received, v_change, v_shift_id)
  returning * into v_sale;

  insert into public.sale_items (sale_id, product_id, barcode, name, unit_price, quantity)
  select
    v_sale.id,
    (item ->> 'product_id')::uuid,
    item ->> 'barcode',
    item ->> 'name',
    (item ->> 'unit_price')::numeric,
    (item ->> 'quantity')::integer
  from jsonb_array_elements(v_items) as item;

  return jsonb_build_object(
    'id', v_sale.id,
    'number', v_sale.number,
    'created_at', v_sale.created_at,
    'total', v_sale.total,
    'payment_method', v_sale.payment_method,
    'amount_received', v_sale.amount_received,
    'change_amount', v_sale.change_amount,
    'shift_id', v_sale.shift_id,
    'items', v_items,
    'staff_id', v_staff_id
  );
end;
$$;

revoke all on function public.cash_shifts_required() from public;
grant execute on function public.cash_shifts_required() to anon, authenticated;
grant execute on function public.checkout_sale(jsonb, text, numeric) to anon, authenticated;

-- Asegura la clave en la config existente (no pisa otros valores).
update public.pos_settings
set data = jsonb_set(data, '{cashShiftsEnabled}', 'true'::jsonb, true)
where id = 'main'
  and not (data ? 'cashShiftsEnabled');

-- <<< END 006_cash_shifts_setting.sql

-- >>> BEGIN 007_void_sales.sql
-- Anulación / devolución de tickets (solo admin).
-- Pegá este archivo en Supabase → SQL Editor → Run.

alter table public.sales
  add column if not exists status text;

update public.sales
set status = 'completed'
where status is null;

alter table public.sales
  alter column status set default 'completed';

alter table public.sales
  alter column status set not null;

do $$
begin
  if not exists (
    select 1 from pg_constraint where conname = 'sales_status_check'
  ) then
    alter table public.sales
      add constraint sales_status_check
      check (status in ('completed', 'voided'));
  end if;
end $$;

alter table public.sales
  add column if not exists voided_at timestamptz;

alter table public.sales
  add column if not exists voided_by uuid references public.staff (id);

alter table public.sales
  add column if not exists void_reason text;

create index if not exists sales_status_idx on public.sales (status);

-- Totales de turno: solo tickets vigentes.
create or replace function public.shift_totals(p_shift_id uuid)
returns jsonb
language sql
stable
security definer
set search_path = public
as $$
  select jsonb_build_object(
    'sales_count', count(*)::integer,
    'sales_total', coalesce(round(sum(s.total), 2), 0),
    'efectivo', coalesce(round(sum(s.total) filter (where s.payment_method = 'efectivo'), 2), 0),
    'debito', coalesce(round(sum(s.total) filter (where s.payment_method = 'debito'), 2), 0),
    'credito', coalesce(round(sum(s.total) filter (where s.payment_method = 'credito'), 2), 0),
    'transferencia', coalesce(round(sum(s.total) filter (where s.payment_method = 'transferencia'), 2), 0)
  )
  from public.sales s
  where s.shift_id = p_shift_id
    and s.status = 'completed';
$$;

create or replace function public.void_sale(p_sale_id uuid, p_reason text)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_admin uuid;
  v_sale public.sales%rowtype;
  v_reason text;
  v_item record;
begin
  v_admin := public.require_admin();
  v_reason := trim(coalesce(p_reason, ''));

  if length(v_reason) < 3 then
    raise exception 'Ingresá un motivo de al menos 3 caracteres';
  end if;
  if length(v_reason) > 200 then
    raise exception 'El motivo es demasiado largo';
  end if;

  select * into v_sale
  from public.sales
  where id = p_sale_id
  for update;

  if v_sale.id is null then
    raise exception 'No se encontró el ticket';
  end if;

  if v_sale.status = 'voided' then
    raise exception 'Ese ticket ya está anulado';
  end if;

  for v_item in
    select product_id, quantity
    from public.sale_items
    where sale_id = v_sale.id
      and product_id is not null
  loop
    update public.products
    set stock = stock + v_item.quantity
    where id = v_item.product_id;
  end loop;

  update public.sales
  set
    status = 'voided',
    voided_at = now(),
    voided_by = v_admin,
    void_reason = v_reason
  where id = v_sale.id
  returning * into v_sale;

  return jsonb_build_object(
    'id', v_sale.id,
    'number', v_sale.number,
    'status', v_sale.status,
    'voided_at', v_sale.voided_at,
    'void_reason', v_sale.void_reason,
    'voided_by', v_sale.voided_by
  );
end;
$$;

revoke all on function public.void_sale(uuid, text) from public;
grant execute on function public.void_sale(uuid, text) to anon, authenticated;

-- <<< END 007_void_sales.sql

-- >>> BEGIN 008_stock_movements.sql
-- Ajustes de stock con historial (entrada / merma). Solo admin.
-- Pegá este archivo en Supabase → SQL Editor → Run.

do $$
begin
  if not exists (select 1 from pg_type where typname = 'stock_movement_kind') then
    create type public.stock_movement_kind as enum ('entrada', 'merma');
  end if;
end $$;

create table if not exists public.stock_movements (
  id uuid primary key default gen_random_uuid(),
  product_id uuid references public.products (id) on delete set null,
  product_name text not null,
  product_barcode text not null,
  kind public.stock_movement_kind not null,
  quantity integer not null check (quantity > 0),
  stock_before integer not null check (stock_before >= 0),
  stock_after integer not null check (stock_after >= 0),
  reason text,
  created_by uuid not null references public.staff (id),
  created_at timestamptz not null default now()
);

create index if not exists stock_movements_product_created_idx
  on public.stock_movements (product_id, created_at desc);

create index if not exists stock_movements_created_at_idx
  on public.stock_movements (created_at desc);

alter table public.stock_movements enable row level security;

drop policy if exists stock_movements_select on public.stock_movements;
create policy stock_movements_select on public.stock_movements
  for select to anon, authenticated
  using (public.current_staff_id() is not null);

drop policy if exists stock_movements_write on public.stock_movements;
create policy stock_movements_write on public.stock_movements
  for all to anon, authenticated
  using (false)
  with check (false);

grant select on public.stock_movements to anon, authenticated;

create or replace function public.adjust_stock(
  p_product_id uuid,
  p_kind text,
  p_quantity integer,
  p_reason text default null
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_admin uuid;
  v_admin_name text;
  v_product public.products%rowtype;
  v_kind public.stock_movement_kind;
  v_reason text;
  v_before integer;
  v_after integer;
  v_row public.stock_movements%rowtype;
begin
  v_admin := public.require_admin();

  select name into v_admin_name
  from public.staff
  where id = v_admin;

  if p_kind is null or p_kind not in ('entrada', 'merma') then
    raise exception 'El tipo de ajuste tiene que ser entrada o merma';
  end if;
  v_kind := p_kind::public.stock_movement_kind;

  if p_quantity is null or p_quantity <= 0 then
    raise exception 'La cantidad tiene que ser un entero mayor a 0';
  end if;
  if p_quantity > 999999 then
    raise exception 'La cantidad es demasiado grande';
  end if;

  v_reason := nullif(trim(coalesce(p_reason, '')), '');
  if v_kind = 'merma' then
    if v_reason is null or length(v_reason) < 3 then
      raise exception 'Ingresá un motivo de al menos 3 caracteres';
    end if;
  end if;
  if v_reason is not null and length(v_reason) > 200 then
    raise exception 'El motivo es demasiado largo';
  end if;

  select * into v_product
  from public.products
  where id = p_product_id
  for update;

  if v_product.id is null then
    raise exception 'No se encontró el producto';
  end if;

  v_before := v_product.stock;

  if v_kind = 'entrada' then
    v_after := v_before + p_quantity;
  else
    if v_before < p_quantity then
      raise exception 'No alcanza el stock de % (hay %)', v_product.name, v_before;
    end if;
    v_after := v_before - p_quantity;
  end if;

  update public.products
  set stock = v_after
  where id = v_product.id;

  insert into public.stock_movements (
    product_id,
    product_name,
    product_barcode,
    kind,
    quantity,
    stock_before,
    stock_after,
    reason,
    created_by
  )
  values (
    v_product.id,
    v_product.name,
    v_product.barcode,
    v_kind,
    p_quantity,
    v_before,
    v_after,
    v_reason,
    v_admin
  )
  returning * into v_row;

  return jsonb_build_object(
    'id', v_row.id,
    'product_id', v_row.product_id,
    'product_name', v_row.product_name,
    'product_barcode', v_row.product_barcode,
    'kind', v_row.kind,
    'quantity', v_row.quantity,
    'stock_before', v_row.stock_before,
    'stock_after', v_row.stock_after,
    'reason', v_row.reason,
    'created_at', v_row.created_at,
    'created_by', jsonb_build_object(
      'id', v_admin,
      'name', coalesce(v_admin_name, '')
    )
  );
end;
$$;

create or replace function public.list_stock_movements(
  p_product_id uuid default null,
  p_limit integer default 50
)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_limit integer;
  v_result jsonb;
begin
  perform public.require_staff();
  v_limit := greatest(1, least(coalesce(p_limit, 50), 200));

  select coalesce(
    jsonb_agg(
      jsonb_build_object(
        'id', m.id,
        'product_id', m.product_id,
        'product_name', m.product_name,
        'product_barcode', m.product_barcode,
        'kind', m.kind,
        'quantity', m.quantity,
        'stock_before', m.stock_before,
        'stock_after', m.stock_after,
        'reason', m.reason,
        'created_at', m.created_at,
        'created_by', jsonb_build_object(
          'id', s.id,
          'name', coalesce(s.name, '')
        )
      )
      order by m.created_at desc
    ),
    '[]'::jsonb
  )
  into v_result
  from (
    select *
    from public.stock_movements
    where p_product_id is null or product_id = p_product_id
    order by created_at desc
    limit v_limit
  ) m
  left join public.staff s on s.id = m.created_by;

  return v_result;
end;
$$;

revoke all on function public.adjust_stock(uuid, text, integer, text) from public;
revoke all on function public.list_stock_movements(uuid, integer) from public;
grant execute on function public.adjust_stock(uuid, text, integer, text) to anon, authenticated;
grant execute on function public.list_stock_movements(uuid, integer) to anon, authenticated;

-- <<< END 008_stock_movements.sql

-- >>> BEGIN 009_ticket_discounts.sql
-- Descuentos en el ticket (%, monto, tope y PIN admin).
-- Pegá este archivo en Supabase → SQL Editor → Run.

alter table public.sales
  add column if not exists subtotal numeric(12, 2);

alter table public.sales
  add column if not exists discount_amount numeric(12, 2);

alter table public.sales
  add column if not exists discount_percent numeric(5, 2);

alter table public.sales
  add column if not exists discount_authorized_by uuid references public.staff (id);

update public.sales
set
  subtotal = coalesce(subtotal, total),
  discount_amount = coalesce(discount_amount, 0)
where subtotal is null
   or discount_amount is null;

alter table public.sales
  alter column subtotal set default 0;

alter table public.sales
  alter column discount_amount set default 0;

alter table public.sales
  alter column subtotal set not null;

alter table public.sales
  alter column discount_amount set not null;

do $$
begin
  if not exists (
    select 1 from pg_constraint where conname = 'sales_discount_amount_check'
  ) then
    alter table public.sales
      add constraint sales_discount_amount_check
      check (discount_amount >= 0);
  end if;
end $$;

do $$
begin
  if not exists (
    select 1 from pg_constraint where conname = 'sales_discount_percent_check'
  ) then
    alter table public.sales
      add constraint sales_discount_percent_check
      check (discount_percent is null or (discount_percent >= 0 and discount_percent <= 100));
  end if;
end $$;

-- Defaults en config existente (no pisa valores ya guardados).
update public.pos_settings
set data = jsonb_set(data, '{discountsEnabled}', 'true'::jsonb, true)
where id = 'main'
  and not (data ? 'discountsEnabled');

update public.pos_settings
set data = jsonb_set(data, '{maxDiscountPercent}', '50'::jsonb, true)
where id = 'main'
  and not (data ? 'maxDiscountPercent');

update public.pos_settings
set data = jsonb_set(data, '{requirePinAbovePercent}', '10'::jsonb, true)
where id = 'main'
  and not (data ? 'requirePinAbovePercent');

create or replace function public.discounts_enabled()
returns boolean
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_enabled boolean;
begin
  select coalesce((data ->> 'discountsEnabled')::boolean, true)
  into v_enabled
  from public.pos_settings
  where id = 'main';

  return coalesce(v_enabled, true);
end;
$$;

create or replace function public.max_discount_percent()
returns numeric
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_value numeric;
begin
  select coalesce((data ->> 'maxDiscountPercent')::numeric, 50)
  into v_value
  from public.pos_settings
  where id = 'main';

  if v_value is null or v_value < 0 then
    return 0;
  end if;
  if v_value > 100 then
    return 100;
  end if;
  return v_value;
end;
$$;

create or replace function public.require_pin_above_percent()
returns numeric
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_value numeric;
begin
  select coalesce((data ->> 'requirePinAbovePercent')::numeric, 10)
  into v_value
  from public.pos_settings
  where id = 'main';

  if v_value is null or v_value < 0 then
    return 0;
  end if;
  if v_value > 100 then
    return 100;
  end if;
  return v_value;
end;
$$;

-- Valida PIN de un admin activo sin crear sesión.
create or replace function public.verify_admin_pin(p_pin text)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_admin public.staff%rowtype;
begin
  perform public.require_staff();
  perform public.validate_staff_pin(p_pin);

  for v_admin in
    select *
    from public.staff
    where role = 'admin'
      and active = true
    order by created_at asc
  loop
    if v_admin.pin_hash is not distinct from extensions.crypt(p_pin, v_admin.pin_hash) then
      return v_admin.id;
    end if;
  end loop;

  raise exception 'PIN de administrador incorrecto';
end;
$$;

drop function if exists public.checkout_sale(jsonb, text, numeric);

create or replace function public.checkout_sale(
  p_items jsonb,
  p_payment_method text,
  p_amount_received numeric default null,
  p_discount_amount numeric default null,
  p_discount_percent numeric default null,
  p_admin_pin text default null
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_staff_id uuid;
  v_shift_id uuid;
  v_item jsonb;
  v_product public.products%rowtype;
  v_quantity integer;
  v_subtotal numeric(12, 2) := 0;
  v_discount numeric(12, 2) := 0;
  v_discount_percent numeric(5, 2) := null;
  v_total numeric(12, 2) := 0;
  v_change numeric(12, 2);
  v_sale public.sales%rowtype;
  v_items jsonb := '[]'::jsonb;
  v_require_shift boolean;
  v_has_amount boolean;
  v_has_percent boolean;
  v_effective_pct numeric(8, 4) := 0;
  v_max_pct numeric;
  v_pin_above numeric;
  v_authorized_by uuid := null;
begin
  v_staff_id := public.require_staff();
  v_require_shift := public.cash_shifts_required();

  if v_require_shift then
    select id into v_shift_id
    from public.cash_shifts
    where status = 'open'
    order by opened_at desc
    limit 1;

    if v_shift_id is null then
      raise exception 'Tenés que abrir la caja antes de cobrar';
    end if;
  else
    v_shift_id := null;
  end if;

  if p_payment_method not in ('efectivo', 'debito', 'credito', 'transferencia') then
    raise exception 'Medio de pago inválido';
  end if;

  if p_items is null or jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) = 0 then
    raise exception 'El ticket está vacío';
  end if;

  for v_item in select * from jsonb_array_elements(p_items)
  loop
    v_quantity := (v_item ->> 'quantity')::integer;
    if v_quantity is null or v_quantity <= 0 then
      raise exception 'Cantidad inválida';
    end if;

    select * into v_product
    from public.products
    where id = (v_item ->> 'product_id')::uuid
    for update;

    if not found then
      raise exception 'Hay un producto del ticket que ya no está en el catálogo';
    end if;

    if v_product.stock < v_quantity then
      raise exception 'No alcanza el stock de %', v_product.name;
    end if;

    update public.products
    set stock = stock - v_quantity
    where id = v_product.id;

    v_subtotal := v_subtotal + round(v_product.price * v_quantity, 2);
    v_items := v_items || jsonb_build_array(
      jsonb_build_object(
        'product_id', v_product.id,
        'barcode', v_product.barcode,
        'name', v_product.name,
        'unit_price', v_product.price,
        'quantity', v_quantity
      )
    );
  end loop;

  v_subtotal := round(v_subtotal, 2);

  v_has_amount := p_discount_amount is not null and p_discount_amount > 0;
  v_has_percent := p_discount_percent is not null and p_discount_percent > 0;

  if v_has_amount and v_has_percent then
    raise exception 'Usá descuento por porcentaje o por monto, no los dos';
  end if;

  if v_has_amount or v_has_percent then
    if not public.discounts_enabled() then
      raise exception 'Los descuentos están deshabilitados';
    end if;

    if v_has_percent then
      if p_discount_percent > 100 then
        raise exception 'El descuento no puede superar el 100%%';
      end if;
      v_discount_percent := round(p_discount_percent, 2);
      v_discount := round(v_subtotal * v_discount_percent / 100.0, 2);
    else
      v_discount := round(p_discount_amount, 2);
      if v_discount > v_subtotal then
        raise exception 'El descuento no puede ser mayor que el subtotal';
      end if;
      if v_subtotal > 0 then
        v_discount_percent := round((v_discount / v_subtotal) * 100.0, 2);
      else
        v_discount_percent := 0;
      end if;
    end if;

    if v_discount > v_subtotal then
      v_discount := v_subtotal;
    end if;

    if v_subtotal > 0 then
      v_effective_pct := round((v_discount / v_subtotal) * 100.0, 4);
    else
      v_effective_pct := 0;
    end if;

    v_max_pct := public.max_discount_percent();
    v_pin_above := public.require_pin_above_percent();

    if v_effective_pct > v_max_pct then
      raise exception 'El descuento supera el máximo permitido (%)%%', v_max_pct;
    end if;

    if v_effective_pct > v_pin_above then
      if public.current_staff_role() = 'admin' then
        v_authorized_by := v_staff_id;
      else
        if p_admin_pin is null or trim(p_admin_pin) = '' then
          raise exception 'Este descuento requiere PIN de administrador';
        end if;
        v_authorized_by := public.verify_admin_pin(p_admin_pin);
      end if;
    end if;
  else
    v_discount := 0;
    v_discount_percent := null;
  end if;

  v_total := round(v_subtotal - v_discount, 2);
  if v_total < 0 then
    v_total := 0;
  end if;

  if p_payment_method = 'efectivo' then
    if p_amount_received is null or p_amount_received < v_total then
      raise exception 'El monto recibido no alcanza';
    end if;
    v_change := round(p_amount_received - v_total, 2);
  else
    p_amount_received := null;
    v_change := null;
  end if;

  insert into public.sales (
    total,
    subtotal,
    discount_amount,
    discount_percent,
    discount_authorized_by,
    payment_method,
    amount_received,
    change_amount,
    shift_id
  )
  values (
    v_total,
    v_subtotal,
    v_discount,
    v_discount_percent,
    v_authorized_by,
    p_payment_method,
    p_amount_received,
    v_change,
    v_shift_id
  )
  returning * into v_sale;

  insert into public.sale_items (sale_id, product_id, barcode, name, unit_price, quantity)
  select
    v_sale.id,
    (item ->> 'product_id')::uuid,
    item ->> 'barcode',
    item ->> 'name',
    (item ->> 'unit_price')::numeric,
    (item ->> 'quantity')::integer
  from jsonb_array_elements(v_items) as item;

  return jsonb_build_object(
    'id', v_sale.id,
    'number', v_sale.number,
    'created_at', v_sale.created_at,
    'total', v_sale.total,
    'subtotal', v_sale.subtotal,
    'discount_amount', v_sale.discount_amount,
    'discount_percent', v_sale.discount_percent,
    'discount_authorized_by', v_sale.discount_authorized_by,
    'payment_method', v_sale.payment_method,
    'amount_received', v_sale.amount_received,
    'change_amount', v_sale.change_amount,
    'shift_id', v_sale.shift_id,
    'items', v_items,
    'staff_id', v_staff_id
  );
end;
$$;

revoke all on function public.discounts_enabled() from public;
revoke all on function public.max_discount_percent() from public;
revoke all on function public.require_pin_above_percent() from public;
revoke all on function public.verify_admin_pin(text) from public;
revoke all on function public.checkout_sale(jsonb, text, numeric, numeric, numeric, text) from public;

grant execute on function public.discounts_enabled() to anon, authenticated;
grant execute on function public.max_discount_percent() to anon, authenticated;
grant execute on function public.require_pin_above_percent() to anon, authenticated;
grant execute on function public.verify_admin_pin(text) to anon, authenticated;
grant execute on function public.checkout_sale(jsonb, text, numeric, numeric, numeric, text) to anon, authenticated;

-- <<< END 009_ticket_discounts.sql

-- >>> BEGIN 010_inventory.sql
-- Inventario físico: aplica conteos y registra movimientos con source = inventario.
-- Pegá este archivo en Supabase → SQL Editor → Run.

alter table public.stock_movements
  add column if not exists source text;

update public.stock_movements
set source = 'ajuste'
where source is null;

alter table public.stock_movements
  alter column source set default 'ajuste';

alter table public.stock_movements
  alter column source set not null;

do $$
begin
  if not exists (
    select 1 from pg_constraint where conname = 'stock_movements_source_check'
  ) then
    alter table public.stock_movements
      add constraint stock_movements_source_check
      check (source in ('ajuste', 'inventario'));
  end if;
end $$;

create index if not exists stock_movements_source_created_idx
  on public.stock_movements (source, created_at desc);

-- Ajustes manuales: marcan source = ajuste.
create or replace function public.adjust_stock(
  p_product_id uuid,
  p_kind text,
  p_quantity integer,
  p_reason text default null
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_admin uuid;
  v_admin_name text;
  v_product public.products%rowtype;
  v_kind public.stock_movement_kind;
  v_reason text;
  v_before integer;
  v_after integer;
  v_row public.stock_movements%rowtype;
begin
  v_admin := public.require_admin();

  select name into v_admin_name
  from public.staff
  where id = v_admin;

  if p_kind is null or p_kind not in ('entrada', 'merma') then
    raise exception 'El tipo de ajuste tiene que ser entrada o merma';
  end if;
  v_kind := p_kind::public.stock_movement_kind;

  if p_quantity is null or p_quantity <= 0 then
    raise exception 'La cantidad tiene que ser un entero mayor a 0';
  end if;
  if p_quantity > 999999 then
    raise exception 'La cantidad es demasiado grande';
  end if;

  v_reason := nullif(trim(coalesce(p_reason, '')), '');
  if v_kind = 'merma' then
    if v_reason is null or length(v_reason) < 3 then
      raise exception 'Ingresá un motivo de al menos 3 caracteres';
    end if;
  end if;
  if v_reason is not null and length(v_reason) > 200 then
    raise exception 'El motivo es demasiado largo';
  end if;

  select * into v_product
  from public.products
  where id = p_product_id
  for update;

  if v_product.id is null then
    raise exception 'No se encontró el producto';
  end if;

  v_before := v_product.stock;

  if v_kind = 'entrada' then
    v_after := v_before + p_quantity;
  else
    if v_before < p_quantity then
      raise exception 'No alcanza el stock de % (hay %)', v_product.name, v_before;
    end if;
    v_after := v_before - p_quantity;
  end if;

  update public.products
  set stock = v_after
  where id = v_product.id;

  insert into public.stock_movements (
    product_id,
    product_name,
    product_barcode,
    kind,
    quantity,
    stock_before,
    stock_after,
    reason,
    source,
    created_by
  )
  values (
    v_product.id,
    v_product.name,
    v_product.barcode,
    v_kind,
    p_quantity,
    v_before,
    v_after,
    v_reason,
    'ajuste',
    v_admin
  )
  returning * into v_row;

  return jsonb_build_object(
    'id', v_row.id,
    'product_id', v_row.product_id,
    'product_name', v_row.product_name,
    'product_barcode', v_row.product_barcode,
    'kind', v_row.kind,
    'quantity', v_row.quantity,
    'stock_before', v_row.stock_before,
    'stock_after', v_row.stock_after,
    'reason', v_row.reason,
    'source', v_row.source,
    'created_at', v_row.created_at,
    'created_by', jsonb_build_object(
      'id', v_admin,
      'name', coalesce(v_admin_name, '')
    )
  );
end;
$$;

create or replace function public.list_stock_movements(
  p_product_id uuid default null,
  p_limit integer default 50
)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_limit integer;
  v_result jsonb;
begin
  perform public.require_staff();
  v_limit := greatest(1, least(coalesce(p_limit, 50), 200));

  select coalesce(
    jsonb_agg(
      jsonb_build_object(
        'id', m.id,
        'product_id', m.product_id,
        'product_name', m.product_name,
        'product_barcode', m.product_barcode,
        'kind', m.kind,
        'quantity', m.quantity,
        'stock_before', m.stock_before,
        'stock_after', m.stock_after,
        'reason', m.reason,
        'source', coalesce(m.source, 'ajuste'),
        'created_at', m.created_at,
        'created_by', jsonb_build_object(
          'id', s.id,
          'name', coalesce(s.name, '')
        )
      )
      order by m.created_at desc
    ),
    '[]'::jsonb
  )
  into v_result
  from (
    select *
    from public.stock_movements
    where p_product_id is null or product_id = p_product_id
    order by created_at desc
    limit v_limit
  ) m
  left join public.staff s on s.id = m.created_by;

  return v_result;
end;
$$;

-- p_counts: [{ "product_id": "uuid", "counted": 12 }, ...]
create or replace function public.apply_inventory_count(
  p_counts jsonb,
  p_reason text
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_admin uuid;
  v_admin_name text;
  v_reason text;
  v_item jsonb;
  v_product public.products%rowtype;
  v_counted integer;
  v_before integer;
  v_after integer;
  v_delta integer;
  v_kind public.stock_movement_kind;
  v_row public.stock_movements%rowtype;
  v_movements jsonb := '[]'::jsonb;
  v_counted_n integer := 0;
  v_adjusted_n integer := 0;
  v_unchanged_n integer := 0;
begin
  v_admin := public.require_admin();

  select name into v_admin_name
  from public.staff
  where id = v_admin;

  v_reason := trim(coalesce(p_reason, ''));
  if length(v_reason) < 3 then
    raise exception 'Ingresá un motivo de al menos 3 caracteres';
  end if;
  if length(v_reason) > 200 then
    raise exception 'El motivo es demasiado largo';
  end if;

  if p_counts is null or jsonb_typeof(p_counts) <> 'array' or jsonb_array_length(p_counts) = 0 then
    raise exception 'No hay productos contados para aplicar';
  end if;

  for v_item in select * from jsonb_array_elements(p_counts)
  loop
    v_counted_n := v_counted_n + 1;
    v_counted := (v_item ->> 'counted')::integer;

    if v_counted is null or v_counted < 0 then
      raise exception 'El conteo tiene que ser un entero de 0 para arriba';
    end if;
    if v_counted > 999999 then
      raise exception 'El conteo es demasiado grande';
    end if;

    select * into v_product
    from public.products
    where id = (v_item ->> 'product_id')::uuid
    for update;

    if not found then
      raise exception 'Hay un producto del conteo que ya no está en el catálogo';
    end if;

    v_before := v_product.stock;
    v_after := v_counted;

    if v_after = v_before then
      v_unchanged_n := v_unchanged_n + 1;
      continue;
    end if;

    v_delta := abs(v_after - v_before);
    if v_after > v_before then
      v_kind := 'entrada';
    else
      v_kind := 'merma';
    end if;

    update public.products
    set stock = v_after
    where id = v_product.id;

    insert into public.stock_movements (
      product_id,
      product_name,
      product_barcode,
      kind,
      quantity,
      stock_before,
      stock_after,
      reason,
      source,
      created_by
    )
    values (
      v_product.id,
      v_product.name,
      v_product.barcode,
      v_kind,
      v_delta,
      v_before,
      v_after,
      v_reason,
      'inventario',
      v_admin
    )
    returning * into v_row;

    v_adjusted_n := v_adjusted_n + 1;
    v_movements := v_movements || jsonb_build_array(
      jsonb_build_object(
        'id', v_row.id,
        'product_id', v_row.product_id,
        'product_name', v_row.product_name,
        'product_barcode', v_row.product_barcode,
        'kind', v_row.kind,
        'quantity', v_row.quantity,
        'stock_before', v_row.stock_before,
        'stock_after', v_row.stock_after,
        'reason', v_row.reason,
        'source', v_row.source,
        'created_at', v_row.created_at,
        'created_by', jsonb_build_object(
          'id', v_admin,
          'name', coalesce(v_admin_name, '')
        )
      )
    );
  end loop;

  return jsonb_build_object(
    'counted', v_counted_n,
    'adjusted', v_adjusted_n,
    'unchanged', v_unchanged_n,
    'reason', v_reason,
    'movements', v_movements
  );
end;
$$;

revoke all on function public.adjust_stock(uuid, text, integer, text) from public;
revoke all on function public.list_stock_movements(uuid, integer) from public;
revoke all on function public.apply_inventory_count(jsonb, text) from public;

grant execute on function public.adjust_stock(uuid, text, integer, text) to anon, authenticated;
grant execute on function public.list_stock_movements(uuid, integer) to anon, authenticated;
grant execute on function public.apply_inventory_count(jsonb, text) to anon, authenticated;

-- <<< END 010_inventory.sql

-- >>> BEGIN 011_checkout_idempotency.sql
-- Idempotencia de cobro (client_id) para reintentos offline sin doble ticket.
-- Pegá este archivo en Supabase → SQL Editor → Run.

alter table public.sales
  add column if not exists client_id text;

create unique index if not exists sales_client_id_unique
  on public.sales (client_id)
  where client_id is not null;

create or replace function public.sale_checkout_payload(p_sale public.sales, p_staff_id uuid default null)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_items jsonb;
begin
  select coalesce(
    jsonb_agg(
      jsonb_build_object(
        'product_id', si.product_id,
        'barcode', si.barcode,
        'name', si.name,
        'unit_price', si.unit_price,
        'quantity', si.quantity
      )
      order by si.name
    ),
    '[]'::jsonb
  )
  into v_items
  from public.sale_items si
  where si.sale_id = p_sale.id;

  return jsonb_build_object(
    'id', p_sale.id,
    'number', p_sale.number,
    'created_at', p_sale.created_at,
    'total', p_sale.total,
    'subtotal', p_sale.subtotal,
    'discount_amount', p_sale.discount_amount,
    'discount_percent', p_sale.discount_percent,
    'discount_authorized_by', p_sale.discount_authorized_by,
    'payment_method', p_sale.payment_method,
    'amount_received', p_sale.amount_received,
    'change_amount', p_sale.change_amount,
    'shift_id', p_sale.shift_id,
    'client_id', p_sale.client_id,
    'items', v_items,
    'staff_id', p_staff_id,
    'replayed', true
  );
end;
$$;

drop function if exists public.checkout_sale(jsonb, text, numeric, numeric, numeric, text);

create or replace function public.checkout_sale(
  p_items jsonb,
  p_payment_method text,
  p_amount_received numeric default null,
  p_discount_amount numeric default null,
  p_discount_percent numeric default null,
  p_admin_pin text default null,
  p_client_id text default null
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_staff_id uuid;
  v_shift_id uuid;
  v_item jsonb;
  v_product public.products%rowtype;
  v_quantity integer;
  v_subtotal numeric(12, 2) := 0;
  v_discount numeric(12, 2) := 0;
  v_discount_percent numeric(5, 2) := null;
  v_total numeric(12, 2) := 0;
  v_change numeric(12, 2);
  v_sale public.sales%rowtype;
  v_items jsonb := '[]'::jsonb;
  v_require_shift boolean;
  v_has_amount boolean;
  v_has_percent boolean;
  v_effective_pct numeric(8, 4) := 0;
  v_max_pct numeric;
  v_pin_above numeric;
  v_authorized_by uuid := null;
  v_client_id text;
begin
  v_staff_id := public.require_staff();

  v_client_id := nullif(trim(coalesce(p_client_id, '')), '');
  if v_client_id is not null then
    if length(v_client_id) < 8 or length(v_client_id) > 80 then
      raise exception 'El identificador de cobro no es válido';
    end if;
    -- Evita carrera entre dos reintentos del mismo client_id.
    perform pg_advisory_xact_lock(hashtext(v_client_id));

    select * into v_sale
    from public.sales
    where client_id = v_client_id;

    if found then
      return public.sale_checkout_payload(v_sale, v_staff_id);
    end if;
  end if;

  v_require_shift := public.cash_shifts_required();

  if v_require_shift then
    select id into v_shift_id
    from public.cash_shifts
    where status = 'open'
    order by opened_at desc
    limit 1;

    if v_shift_id is null then
      raise exception 'Tenés que abrir la caja antes de cobrar';
    end if;
  else
    v_shift_id := null;
  end if;

  if p_payment_method not in ('efectivo', 'debito', 'credito', 'transferencia') then
    raise exception 'Medio de pago inválido';
  end if;

  if p_items is null or jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) = 0 then
    raise exception 'El ticket está vacío';
  end if;

  for v_item in select * from jsonb_array_elements(p_items)
  loop
    v_quantity := (v_item ->> 'quantity')::integer;
    if v_quantity is null or v_quantity <= 0 then
      raise exception 'Cantidad inválida';
    end if;

    select * into v_product
    from public.products
    where id = (v_item ->> 'product_id')::uuid
    for update;

    if not found then
      raise exception 'Hay un producto del ticket que ya no está en el catálogo';
    end if;

    if v_product.stock < v_quantity then
      raise exception 'No alcanza el stock de %', v_product.name;
    end if;

    update public.products
    set stock = stock - v_quantity
    where id = v_product.id;

    v_subtotal := v_subtotal + round(v_product.price * v_quantity, 2);
    v_items := v_items || jsonb_build_array(
      jsonb_build_object(
        'product_id', v_product.id,
        'barcode', v_product.barcode,
        'name', v_product.name,
        'unit_price', v_product.price,
        'quantity', v_quantity
      )
    );
  end loop;

  v_subtotal := round(v_subtotal, 2);

  v_has_amount := p_discount_amount is not null and p_discount_amount > 0;
  v_has_percent := p_discount_percent is not null and p_discount_percent > 0;

  if v_has_amount and v_has_percent then
    raise exception 'Usá descuento por porcentaje o por monto, no los dos';
  end if;

  if v_has_amount or v_has_percent then
    if not public.discounts_enabled() then
      raise exception 'Los descuentos están deshabilitados';
    end if;

    if v_has_percent then
      if p_discount_percent > 100 then
        raise exception 'El descuento no puede superar el 100%%';
      end if;
      v_discount_percent := round(p_discount_percent, 2);
      v_discount := round(v_subtotal * v_discount_percent / 100.0, 2);
    else
      v_discount := round(p_discount_amount, 2);
      if v_discount > v_subtotal then
        raise exception 'El descuento no puede ser mayor que el subtotal';
      end if;
      if v_subtotal > 0 then
        v_discount_percent := round((v_discount / v_subtotal) * 100.0, 2);
      else
        v_discount_percent := 0;
      end if;
    end if;

    if v_discount > v_subtotal then
      v_discount := v_subtotal;
    end if;

    if v_subtotal > 0 then
      v_effective_pct := round((v_discount / v_subtotal) * 100.0, 4);
    else
      v_effective_pct := 0;
    end if;

    v_max_pct := public.max_discount_percent();
    v_pin_above := public.require_pin_above_percent();

    if v_effective_pct > v_max_pct then
      raise exception 'El descuento supera el máximo permitido (%)%%', v_max_pct;
    end if;

    if v_effective_pct > v_pin_above then
      if public.current_staff_role() = 'admin' then
        v_authorized_by := v_staff_id;
      else
        if p_admin_pin is null or trim(p_admin_pin) = '' then
          raise exception 'Este descuento requiere PIN de administrador';
        end if;
        v_authorized_by := public.verify_admin_pin(p_admin_pin);
      end if;
    end if;
  else
    v_discount := 0;
    v_discount_percent := null;
  end if;

  v_total := round(v_subtotal - v_discount, 2);
  if v_total < 0 then
    v_total := 0;
  end if;

  if p_payment_method = 'efectivo' then
    if p_amount_received is null or p_amount_received < v_total then
      raise exception 'El monto recibido no alcanza';
    end if;
    v_change := round(p_amount_received - v_total, 2);
  else
    p_amount_received := null;
    v_change := null;
  end if;

  insert into public.sales (
    total,
    subtotal,
    discount_amount,
    discount_percent,
    discount_authorized_by,
    payment_method,
    amount_received,
    change_amount,
    shift_id,
    client_id
  )
  values (
    v_total,
    v_subtotal,
    v_discount,
    v_discount_percent,
    v_authorized_by,
    p_payment_method,
    p_amount_received,
    v_change,
    v_shift_id,
    v_client_id
  )
  returning * into v_sale;

  insert into public.sale_items (sale_id, product_id, barcode, name, unit_price, quantity)
  select
    v_sale.id,
    (item ->> 'product_id')::uuid,
    item ->> 'barcode',
    item ->> 'name',
    (item ->> 'unit_price')::numeric,
    (item ->> 'quantity')::integer
  from jsonb_array_elements(v_items) as item;

  return jsonb_build_object(
    'id', v_sale.id,
    'number', v_sale.number,
    'created_at', v_sale.created_at,
    'total', v_sale.total,
    'subtotal', v_sale.subtotal,
    'discount_amount', v_sale.discount_amount,
    'discount_percent', v_sale.discount_percent,
    'discount_authorized_by', v_sale.discount_authorized_by,
    'payment_method', v_sale.payment_method,
    'amount_received', v_sale.amount_received,
    'change_amount', v_sale.change_amount,
    'shift_id', v_sale.shift_id,
    'client_id', v_sale.client_id,
    'items', v_items,
    'staff_id', v_staff_id,
    'replayed', false
  );
end;
$$;

revoke all on function public.sale_checkout_payload(public.sales, uuid) from public;
revoke all on function public.checkout_sale(jsonb, text, numeric, numeric, numeric, text, text) from public;

grant execute on function public.checkout_sale(jsonb, text, numeric, numeric, numeric, text, text) to anon, authenticated;

-- <<< END 011_checkout_idempotency.sql

-- >>> BEGIN 012_businesses.sql
-- Multi-negocio: businesses, business_id, DEMO, login por código.
-- Pegá este archivo en Supabase → SQL Editor → Run (después de 011).

-- =============================================================================
-- Schema
-- =============================================================================

create table if not exists public.businesses (
  id uuid primary key default gen_random_uuid(),
  code text not null,
  name text not null,
  created_at timestamptz not null default now(),
  constraint businesses_code_unique unique (code),
  constraint businesses_code_format check (code ~ '^[A-Z0-9]{3,16}$'),
  constraint businesses_name_not_blank check (length(trim(name)) > 0)
);

create index if not exists businesses_code_idx on public.businesses (code);

insert into public.businesses (code, name)
values ('DEMO', 'Demo')
on conflict (code) do nothing;

do $$
declare
  v_demo uuid;
begin
  select id into v_demo from public.businesses where code = 'DEMO';

  -- staff
  alter table public.staff add column if not exists business_id uuid;
  update public.staff set business_id = v_demo where business_id is null;
  alter table public.staff alter column business_id set not null;
  if not exists (
    select 1 from pg_constraint where conname = 'staff_business_id_fkey'
  ) then
    alter table public.staff
      add constraint staff_business_id_fkey
      foreign key (business_id) references public.businesses (id);
  end if;

  -- products
  alter table public.products add column if not exists business_id uuid;
  update public.products set business_id = v_demo where business_id is null;
  alter table public.products alter column business_id set not null;
  if not exists (
    select 1 from pg_constraint where conname = 'products_business_id_fkey'
  ) then
    alter table public.products
      add constraint products_business_id_fkey
      foreign key (business_id) references public.businesses (id);
  end if;

  -- sales
  alter table public.sales add column if not exists business_id uuid;
  update public.sales set business_id = v_demo where business_id is null;
  alter table public.sales alter column business_id set not null;
  if not exists (
    select 1 from pg_constraint where conname = 'sales_business_id_fkey'
  ) then
    alter table public.sales
      add constraint sales_business_id_fkey
      foreign key (business_id) references public.businesses (id);
  end if;

  -- cash_shifts
  if to_regclass('public.cash_shifts') is not null then
    alter table public.cash_shifts add column if not exists business_id uuid;
    update public.cash_shifts set business_id = v_demo where business_id is null;
    alter table public.cash_shifts alter column business_id set not null;
    if not exists (
      select 1 from pg_constraint where conname = 'cash_shifts_business_id_fkey'
    ) then
      alter table public.cash_shifts
        add constraint cash_shifts_business_id_fkey
        foreign key (business_id) references public.businesses (id);
    end if;
  end if;

  -- stock_movements
  if to_regclass('public.stock_movements') is not null then
    alter table public.stock_movements add column if not exists business_id uuid;
    update public.stock_movements set business_id = v_demo where business_id is null;
    alter table public.stock_movements alter column business_id set not null;
    if not exists (
      select 1 from pg_constraint where conname = 'stock_movements_business_id_fkey'
    ) then
      alter table public.stock_movements
        add constraint stock_movements_business_id_fkey
        foreign key (business_id) references public.businesses (id);
    end if;
  end if;

  -- pos_settings: de id='main' a PK business_id
  alter table public.pos_settings add column if not exists business_id uuid;
  update public.pos_settings set business_id = v_demo where id = 'main' and business_id is null;
  update public.pos_settings set business_id = v_demo where business_id is null;

  if not exists (select 1 from public.pos_settings where business_id = v_demo) then
    insert into public.pos_settings (id, business_id, data)
    values (
      v_demo::text,
      v_demo,
      jsonb_build_object(
        'businessName', 'Demo',
        'tagline', 'Punto de venta',
        'lowStockThreshold', 5,
        'receiptFooter', 'Comprobante interno, no fiscal',
        'enabledPayments', jsonb_build_array('efectivo', 'debito', 'credito', 'transferencia'),
        'showScanHints', true,
        'cashShiftsEnabled', true,
        'discountsEnabled', true,
        'maxDiscountPercent', 50,
        'requirePinAbovePercent', 10
      )
    );
  end if;

  alter table public.pos_settings alter column business_id set not null;

  if not exists (
    select 1 from pg_constraint where conname = 'pos_settings_business_id_fkey'
  ) then
    alter table public.pos_settings
      add constraint pos_settings_business_id_fkey
      foreign key (business_id) references public.businesses (id);
  end if;
end $$;

-- Drop old uniques / checks and recreate scoped
alter table public.staff drop constraint if exists staff_name_unique;
alter table public.products drop constraint if exists products_barcode_unique;

do $$
begin
  if not exists (
    select 1 from pg_constraint where conname = 'staff_business_name_unique'
  ) then
    alter table public.staff
      add constraint staff_business_name_unique unique (business_id, name);
  end if;
  if not exists (
    select 1 from pg_constraint where conname = 'products_business_barcode_unique'
  ) then
    alter table public.products
      add constraint products_business_barcode_unique unique (business_id, barcode);
  end if;
end $$;

drop index if exists public.cash_shifts_one_open_idx;
create unique index if not exists cash_shifts_one_open_per_business_idx
  on public.cash_shifts (business_id)
  where status = 'open';

drop index if exists public.sales_client_id_unique;
create unique index if not exists sales_business_client_id_unique
  on public.sales (business_id, client_id)
  where client_id is not null;

-- pos_settings: cambiar PK a business_id
do $$
begin
  -- quitar check id = 'main' si existe
  if exists (
    select 1 from pg_constraint
    where conrelid = 'public.pos_settings'::regclass
      and contype = 'c'
      and pg_get_constraintdef(oid) ilike '%main%'
  ) then
    execute (
      select 'alter table public.pos_settings drop constraint ' || quote_ident(conname)
      from pg_constraint
      where conrelid = 'public.pos_settings'::regclass
        and contype = 'c'
        and pg_get_constraintdef(oid) ilike '%main%'
      limit 1
    );
  end if;

  alter table public.pos_settings drop constraint if exists pos_settings_pkey;
  alter table public.pos_settings drop column if exists id;
  if not exists (
    select 1 from pg_constraint where conname = 'pos_settings_pkey'
  ) then
    alter table public.pos_settings add primary key (business_id);
  end if;
end $$;

create index if not exists staff_business_id_idx on public.staff (business_id);
create index if not exists products_business_id_idx on public.products (business_id);
create index if not exists sales_business_id_idx on public.sales (business_id);
create index if not exists cash_shifts_business_id_idx on public.cash_shifts (business_id);
create index if not exists stock_movements_business_id_idx on public.stock_movements (business_id);


-- =============================================================================
-- Helpers
-- =============================================================================

create or replace function public.normalize_business_code(p_code text)
returns text
language sql
immutable
as $$
  select upper(regexp_replace(coalesce(trim(p_code), ''), '[^A-Za-z0-9]', '', 'g'));
$$;

create or replace function public.current_business_id()
returns uuid
language sql
stable
security definer
set search_path = public
as $$
  select s.business_id
  from public.staff_sessions sess
  join public.staff s on s.id = sess.staff_id
  where sess.token = public.staff_session_token()
    and sess.expires_at > now()
    and s.active
  limit 1;
$$;

create or replace function public.require_business()
returns uuid
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_id uuid;
begin
  v_id := public.current_business_id();
  if v_id is null then
    raise exception 'Tenés que iniciar sesión';
  end if;
  return v_id;
end;
$$;

create or replace function public.business_payload(p_business public.businesses)
returns jsonb
language sql
stable
as $$
  select jsonb_build_object(
    'id', p_business.id,
    'code', p_business.code,
    'name', p_business.name
  );
$$;

create or replace function public.staff_session_payload(
  p_token uuid,
  p_expires timestamptz,
  p_staff public.staff
)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_business public.businesses;
begin
  select * into v_business from public.businesses where id = p_staff.business_id;
  return jsonb_build_object(
    'token', p_token,
    'expires_at', p_expires,
    'staff', jsonb_build_object(
      'id', p_staff.id,
      'name', p_staff.name,
      'role', p_staff.role
    ),
    'business', case
      when v_business.id is null then null
      else public.business_payload(v_business)
    end
  );
end;
$$;

create or replace function public.default_pos_settings_data(p_name text)
returns jsonb
language sql
immutable
as $$
  select jsonb_build_object(
    'businessName', coalesce(nullif(trim(p_name), ''), 'Ventas'),
    'tagline', 'Punto de venta',
    'lowStockThreshold', 5,
    'receiptFooter', 'Comprobante interno, no fiscal',
    'enabledPayments', jsonb_build_array('efectivo', 'debito', 'credito', 'transferencia'),
    'showScanHints', true,
    'defaultCategory', 'General',
    'suggestedCategories', jsonb_build_array('Bebidas', 'Golosinas', 'Snacks', 'Almacén', 'General'),
    'defaultStock', 1,
    'showRestoreExamples', true,
    'cashShiftsEnabled', true,
    'kioskModeEnabled', false,
    'autoPrintReceipt', true,
    'discountsEnabled', true,
    'maxDiscountPercent', 50,
    'requirePinAbovePercent', 10
  );
$$;

-- Auto-asigna business_id en inserts directos (productos).
create or replace function public.set_row_business_id()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_biz uuid := public.current_business_id();
begin
  if new.business_id is null then
    if v_biz is null then
      raise exception 'Tenés que iniciar sesión';
    end if;
    new.business_id := v_biz;
  elsif v_biz is not null and new.business_id is distinct from v_biz then
    raise exception 'Negocio inválido';
  end if;
  return new;
end;
$$;

drop trigger if exists products_set_business_id on public.products;
create trigger products_set_business_id
before insert on public.products
for each row
execute function public.set_row_business_id();

-- =============================================================================
-- Auth / businesses RPCs
-- =============================================================================

create or replace function public.resolve_business(p_code text)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_code text;
  v_business public.businesses;
begin
  v_code := public.normalize_business_code(p_code);
  if v_code is null or length(v_code) < 3 or length(v_code) > 16 then
    return null;
  end if;

  select * into v_business
  from public.businesses
  where code = v_code;

  if v_business.id is null then
    return null;
  end if;

  return public.business_payload(v_business);
end;
$$;

drop function if exists public.list_staff_for_login();

create or replace function public.list_staff_for_login(p_code text)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_code text;
  v_business_id uuid;
begin
  v_code := public.normalize_business_code(p_code);
  if v_code is null or length(v_code) < 3 then
    return '[]'::jsonb;
  end if;

  select id into v_business_id
  from public.businesses
  where code = v_code;

  if v_business_id is null then
    return '[]'::jsonb;
  end if;

  return coalesce(
    (
      select jsonb_agg(
        jsonb_build_object(
          'id', s.id,
          'name', s.name,
          'role', s.role
        )
        order by s.name
      )
      from public.staff s
      where s.active
        and s.business_id = v_business_id
    ),
    '[]'::jsonb
  );
end;
$$;

create or replace function public.create_business(
  p_code text,
  p_name text,
  p_admin_name text,
  p_pin text
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_code text;
  v_biz_name text;
  v_admin_name text;
  v_business public.businesses;
  v_staff public.staff;
  v_token uuid;
  v_expires timestamptz := now() + interval '12 hours';
begin
  v_code := public.normalize_business_code(p_code);
  if v_code is null or length(v_code) < 3 or length(v_code) > 16 then
    raise exception 'El código del negocio tiene que tener entre 3 y 16 letras o números';
  end if;

  v_biz_name := trim(coalesce(p_name, ''));
  if v_biz_name = '' or length(v_biz_name) > 80 then
    raise exception 'Ingresá un nombre de negocio válido';
  end if;

  v_admin_name := trim(coalesce(p_admin_name, ''));
  if v_admin_name = '' or length(v_admin_name) > 60 then
    raise exception 'Ingresá un nombre válido';
  end if;

  perform public.validate_staff_pin(p_pin);

  if exists (select 1 from public.businesses where code = v_code) then
    raise exception 'Ya existe un negocio con ese código';
  end if;

  insert into public.businesses (code, name)
  values (v_code, v_biz_name)
  returning * into v_business;

  insert into public.pos_settings (business_id, data)
  values (v_business.id, public.default_pos_settings_data(v_biz_name));

  insert into public.staff (business_id, name, role, pin_hash, active)
  values (v_business.id, v_admin_name, 'admin', public.hash_staff_pin(p_pin), true)
  returning * into v_staff;

  insert into public.staff_sessions (staff_id, expires_at)
  values (v_staff.id, v_expires)
  returning token into v_token;

  return public.staff_session_payload(v_token, v_expires, v_staff);
end;
$$;

-- Compat: si no hay negocios, crea DEMO; si ya hay staff, error.
create or replace function public.create_first_admin(p_name text, p_pin text)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_demo public.businesses;
begin
  if exists (select 1 from public.staff) then
    raise exception 'Ya hay usuarios. Iniciá sesión con un administrador.';
  end if;

  select * into v_demo from public.businesses where code = 'DEMO';
  if v_demo.id is null then
    return public.create_business('DEMO', 'Demo', p_name, p_pin);
  end if;

  -- DEMO existe (migración) pero sin staff: crear admin ahí.
  return public.create_business(
    'DEMO' || substr(replace(gen_random_uuid()::text, '-', ''), 1, 4),
    'Demo',
    p_name,
    p_pin
  );
end;
$$;

-- Fix create_first_admin: when DEMO exists empty of staff, add admin to DEMO instead of random code.
create or replace function public.create_first_admin(p_name text, p_pin text)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_name text;
  v_demo uuid;
  v_staff public.staff;
  v_token uuid;
  v_expires timestamptz := now() + interval '12 hours';
begin
  if exists (select 1 from public.staff) then
    raise exception 'Ya hay usuarios. Iniciá sesión con un administrador.';
  end if;

  v_name := trim(p_name);
  if v_name = '' or length(v_name) > 60 then
    raise exception 'Ingresá un nombre válido';
  end if;
  perform public.validate_staff_pin(p_pin);

  select id into v_demo from public.businesses where code = 'DEMO';
  if v_demo is null then
    return public.create_business('DEMO', 'Demo', v_name, p_pin);
  end if;

  insert into public.pos_settings (business_id, data)
  values (v_demo, public.default_pos_settings_data('Demo'))
  on conflict (business_id) do nothing;

  insert into public.staff (business_id, name, role, pin_hash, active)
  values (v_demo, v_name, 'admin', public.hash_staff_pin(p_pin), true)
  returning * into v_staff;

  insert into public.staff_sessions (staff_id, expires_at)
  values (v_staff.id, v_expires)
  returning token into v_token;

  return public.staff_session_payload(v_token, v_expires, v_staff);
end;
$$;

create or replace function public.staff_login(p_staff_id uuid, p_pin text)
returns jsonb
language plpgsql
security definer
set search_path = public, extensions
as $$
declare
  v_staff public.staff;
  v_token uuid;
  v_expires timestamptz := now() + interval '12 hours';
begin
  perform public.validate_staff_pin(p_pin);

  select * into v_staff
  from public.staff
  where id = p_staff_id and active;

  if v_staff.id is null then
    raise exception 'Usuario no encontrado';
  end if;

  if v_staff.pin_hash is distinct from extensions.crypt(p_pin, v_staff.pin_hash) then
    raise exception 'PIN incorrecto';
  end if;

  delete from public.staff_sessions
  where staff_id = v_staff.id
     or expires_at <= now();

  insert into public.staff_sessions (staff_id, expires_at)
  values (v_staff.id, v_expires)
  returning token into v_token;

  return public.staff_session_payload(v_token, v_expires, v_staff);
end;
$$;

create or replace function public.staff_me()
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_staff public.staff;
  v_token uuid := public.staff_session_token();
  v_expires timestamptz;
begin
  if v_token is null then
    return null;
  end if;

  select s.*, sess.expires_at
  into v_staff.id, v_staff.business_id, v_staff.name, v_staff.role, v_staff.pin_hash,
       v_staff.active, v_staff.created_at, v_staff.updated_at, v_expires
  from public.staff_sessions sess
  join public.staff s on s.id = sess.staff_id
  where sess.token = v_token
    and sess.expires_at > now()
    and s.active;

  if v_staff.id is null then
    delete from public.staff_sessions where token = v_token;
    return null;
  end if;

  return public.staff_session_payload(v_token, v_expires, v_staff);
end;
$$;


create or replace function public.staff_me()
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_staff public.staff;
  v_token uuid := public.staff_session_token();
  v_expires timestamptz;
begin
  if v_token is null then
    return null;
  end if;

  select s.id, s.business_id, s.name, s.role, s.pin_hash, s.active, s.created_at, s.updated_at,
         sess.expires_at
  into v_staff.id, v_staff.business_id, v_staff.name, v_staff.role, v_staff.pin_hash,
       v_staff.active, v_staff.created_at, v_staff.updated_at, v_expires
  from public.staff_sessions sess
  join public.staff s on s.id = sess.staff_id
  where sess.token = v_token
    and sess.expires_at > now()
    and s.active;

  if v_staff.id is null then
    delete from public.staff_sessions where token = v_token;
    return null;
  end if;

  return public.staff_session_payload(v_token, v_expires, v_staff);
end;
$$;

create or replace function public.staff_list_admin()
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_biz uuid;
begin
  perform public.require_admin();
  v_biz := public.require_business();
  return coalesce(
    (
      select jsonb_agg(
        jsonb_build_object(
          'id', s.id,
          'name', s.name,
          'role', s.role,
          'active', s.active,
          'created_at', s.created_at
        )
        order by s.name
      )
      from public.staff s
      where s.business_id = v_biz
    ),
    '[]'::jsonb
  );
end;
$$;

create or replace function public.staff_upsert(
  p_id uuid,
  p_name text,
  p_role text,
  p_pin text,
  p_active boolean
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_name text;
  v_role public.staff_role;
  v_staff public.staff;
  v_admin_count integer;
  v_biz uuid;
begin
  perform public.require_admin();
  v_biz := public.require_business();
  v_name := trim(p_name);
  if v_name = '' or length(v_name) > 60 then
    raise exception 'Ingresá un nombre válido';
  end if;

  if p_role not in ('admin', 'cajero') then
    raise exception 'Rol inválido';
  end if;
  v_role := p_role::public.staff_role;

  if p_id is null then
    if p_pin is null then
      raise exception 'Ingresá un PIN para el usuario nuevo';
    end if;
    perform public.validate_staff_pin(p_pin);
    insert into public.staff (business_id, name, role, pin_hash, active)
    values (v_biz, v_name, v_role, public.hash_staff_pin(p_pin), coalesce(p_active, true))
    returning * into v_staff;
  else
    select * into v_staff
    from public.staff
    where id = p_id and business_id = v_biz;
    if v_staff.id is null then
      raise exception 'Usuario no encontrado';
    end if;

    if v_staff.role = 'admin' and (v_role = 'cajero' or coalesce(p_active, true) = false) then
      select count(*) into v_admin_count
      from public.staff
      where role = 'admin' and active and id <> p_id and business_id = v_biz;
      if v_admin_count = 0 then
        raise exception 'Tiene que quedar al menos un administrador activo';
      end if;
    end if;

    if p_pin is not null and length(trim(p_pin)) > 0 then
      perform public.validate_staff_pin(p_pin);
      update public.staff
      set
        name = v_name,
        role = v_role,
        active = coalesce(p_active, active),
        pin_hash = public.hash_staff_pin(p_pin),
        updated_at = now()
      where id = p_id and business_id = v_biz
      returning * into v_staff;
    else
      update public.staff
      set
        name = v_name,
        role = v_role,
        active = coalesce(p_active, active),
        updated_at = now()
      where id = p_id and business_id = v_biz
      returning * into v_staff;
    end if;

    if coalesce(p_active, true) = false then
      delete from public.staff_sessions where staff_id = p_id;
    end if;
  end if;

  return jsonb_build_object(
    'id', v_staff.id,
    'name', v_staff.name,
    'role', v_staff.role,
    'active', v_staff.active,
    'created_at', v_staff.created_at
  );
end;
$$;

-- Settings helpers scoped
create or replace function public.cash_shifts_required()
returns boolean
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_enabled boolean;
  v_biz uuid := public.current_business_id();
begin
  if v_biz is null then
    return true;
  end if;
  select coalesce((data ->> 'cashShiftsEnabled')::boolean, true)
  into v_enabled
  from public.pos_settings
  where business_id = v_biz;
  return coalesce(v_enabled, true);
end;
$$;

create or replace function public.discounts_enabled()
returns boolean
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_enabled boolean;
  v_biz uuid := public.current_business_id();
begin
  if v_biz is null then
    return true;
  end if;
  select coalesce((data ->> 'discountsEnabled')::boolean, true)
  into v_enabled
  from public.pos_settings
  where business_id = v_biz;
  return coalesce(v_enabled, true);
end;
$$;

create or replace function public.max_discount_percent()
returns numeric
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_value numeric;
  v_biz uuid := public.current_business_id();
begin
  select coalesce((data ->> 'maxDiscountPercent')::numeric, 50)
  into v_value
  from public.pos_settings
  where business_id = v_biz;

  if v_value is null or v_value < 0 then
    return 0;
  end if;
  if v_value > 100 then
    return 100;
  end if;
  return v_value;
end;
$$;

create or replace function public.require_pin_above_percent()
returns numeric
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_value numeric;
  v_biz uuid := public.current_business_id();
begin
  select coalesce((data ->> 'requirePinAbovePercent')::numeric, 10)
  into v_value
  from public.pos_settings
  where business_id = v_biz;

  if v_value is null or v_value < 0 then
    return 0;
  end if;
  if v_value > 100 then
    return 100;
  end if;
  return v_value;
end;
$$;

create or replace function public.verify_admin_pin(p_pin text)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_admin public.staff%rowtype;
  v_biz uuid;
begin
  perform public.require_staff();
  v_biz := public.require_business();
  perform public.validate_staff_pin(p_pin);

  for v_admin in
    select *
    from public.staff
    where role = 'admin'
      and active = true
      and business_id = v_biz
    order by created_at asc
  loop
    if v_admin.pin_hash is not distinct from extensions.crypt(p_pin, v_admin.pin_hash) then
      return v_admin.id;
    end if;
  end loop;

  raise exception 'PIN de administrador incorrecto';
end;
$$;


-- verify_admin_pin needs extensions for crypt
create or replace function public.verify_admin_pin(p_pin text)
returns uuid
language plpgsql
security definer
set search_path = public, extensions
as $$
declare
  v_admin public.staff%rowtype;
  v_biz uuid;
begin
  perform public.require_staff();
  v_biz := public.require_business();
  perform public.validate_staff_pin(p_pin);

  for v_admin in
    select *
    from public.staff
    where role = 'admin'
      and active = true
      and business_id = v_biz
    order by created_at asc
  loop
    if v_admin.pin_hash is not distinct from extensions.crypt(p_pin, v_admin.pin_hash) then
      return v_admin.id;
    end if;
  end loop;

  raise exception 'PIN de administrador incorrecto';
end;
$$;

-- Shifts scoped
create or replace function public.shift_current()
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_shift public.cash_shifts;
  v_biz uuid;
begin
  perform public.require_staff();
  v_biz := public.require_business();

  select * into v_shift
  from public.cash_shifts
  where status = 'open'
    and business_id = v_biz
  order by opened_at desc
  limit 1;

  if v_shift.id is null then
    return null;
  end if;

  return public.shift_payload(v_shift);
end;
$$;

create or replace function public.shift_open(p_opening_cash numeric)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_staff_id uuid;
  v_biz uuid;
  v_shift public.cash_shifts;
begin
  v_staff_id := public.require_staff();
  v_biz := public.require_business();

  if p_opening_cash is null or p_opening_cash < 0 then
    raise exception 'Ingresá el efectivo inicial (0 o más)';
  end if;

  if exists (
    select 1 from public.cash_shifts
    where status = 'open' and business_id = v_biz
  ) then
    raise exception 'Ya hay una caja abierta';
  end if;

  insert into public.cash_shifts (business_id, opened_by, opening_cash, status)
  values (v_biz, v_staff_id, round(p_opening_cash, 2), 'open')
  returning * into v_shift;

  return public.shift_payload(v_shift);
end;
$$;

create or replace function public.shift_close(p_closing_cash numeric, p_notes text default null)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_staff_id uuid;
  v_biz uuid;
  v_shift public.cash_shifts;
  v_totals jsonb;
  v_expected numeric(12, 2);
  v_difference numeric(12, 2);
  v_notes text;
begin
  v_staff_id := public.require_staff();
  v_biz := public.require_business();

  if p_closing_cash is null or p_closing_cash < 0 then
    raise exception 'Ingresá el efectivo contado (0 o más)';
  end if;

  select * into v_shift
  from public.cash_shifts
  where status = 'open'
    and business_id = v_biz
  for update;

  if v_shift.id is null then
    raise exception 'No hay una caja abierta';
  end if;

  v_totals := public.shift_totals(v_shift.id);
  v_expected := round(v_shift.opening_cash + coalesce((v_totals ->> 'efectivo')::numeric, 0), 2);
  v_difference := round(p_closing_cash - v_expected, 2);
  v_notes := nullif(trim(coalesce(p_notes, '')), '');

  update public.cash_shifts
  set
    status = 'closed',
    closed_at = now(),
    closed_by = v_staff_id,
    closing_cash = round(p_closing_cash, 2),
    expected_cash = v_expected,
    cash_difference = v_difference,
    notes = v_notes
  where id = v_shift.id
  returning * into v_shift;

  return public.shift_payload(v_shift);
end;
$$;

create or replace function public.shift_list(p_limit integer default 30)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_limit integer := greatest(1, least(coalesce(p_limit, 30), 100));
  v_biz uuid;
begin
  perform public.require_staff();
  v_biz := public.require_business();

  return coalesce(
    (
      select jsonb_agg(payload order by opened_at desc)
      from (
        select public.shift_payload(cs.*) as payload, cs.opened_at
        from public.cash_shifts cs
        where cs.business_id = v_biz
        order by cs.opened_at desc
        limit v_limit
      ) listed
    ),
    '[]'::jsonb
  );
end;
$$;

create or replace function public.void_sale(p_sale_id uuid, p_reason text)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_admin uuid;
  v_biz uuid;
  v_sale public.sales%rowtype;
  v_reason text;
  v_item record;
begin
  v_admin := public.require_admin();
  v_biz := public.require_business();
  v_reason := trim(coalesce(p_reason, ''));

  if length(v_reason) < 3 then
    raise exception 'Ingresá un motivo de al menos 3 caracteres';
  end if;
  if length(v_reason) > 200 then
    raise exception 'El motivo es demasiado largo';
  end if;

  select * into v_sale
  from public.sales
  where id = p_sale_id
    and business_id = v_biz
  for update;

  if v_sale.id is null then
    raise exception 'No se encontró el ticket';
  end if;

  if v_sale.status = 'voided' then
    raise exception 'Ese ticket ya está anulado';
  end if;

  for v_item in
    select product_id, quantity
    from public.sale_items
    where sale_id = v_sale.id
      and product_id is not null
  loop
    update public.products
    set stock = stock + v_item.quantity
    where id = v_item.product_id
      and business_id = v_biz;
  end loop;

  update public.sales
  set
    status = 'voided',
    voided_at = now(),
    voided_by = v_admin,
    void_reason = v_reason
  where id = v_sale.id
  returning * into v_sale;

  return jsonb_build_object(
    'id', v_sale.id,
    'number', v_sale.number,
    'status', v_sale.status,
    'voided_at', v_sale.voided_at,
    'void_reason', v_sale.void_reason,
    'voided_by', v_admin
  );
end;
$$;


-- Checkout scoped (última firma: descuentos + client_id)
create or replace function public.checkout_sale(
  p_items jsonb,
  p_payment_method text,
  p_amount_received numeric default null,
  p_discount_amount numeric default null,
  p_discount_percent numeric default null,
  p_admin_pin text default null,
  p_client_id text default null
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_staff_id uuid;
  v_biz uuid;
  v_shift_id uuid;
  v_item jsonb;
  v_product public.products%rowtype;
  v_quantity integer;
  v_subtotal numeric(12, 2) := 0;
  v_discount numeric(12, 2) := 0;
  v_discount_percent numeric(5, 2) := null;
  v_total numeric(12, 2) := 0;
  v_change numeric(12, 2);
  v_sale public.sales%rowtype;
  v_items jsonb := '[]'::jsonb;
  v_require_shift boolean;
  v_has_amount boolean;
  v_has_percent boolean;
  v_effective_pct numeric(8, 4) := 0;
  v_max_pct numeric;
  v_pin_above numeric;
  v_authorized_by uuid := null;
  v_client_id text;
begin
  v_staff_id := public.require_staff();
  v_biz := public.require_business();

  v_client_id := nullif(trim(coalesce(p_client_id, '')), '');
  if v_client_id is not null then
    if length(v_client_id) < 8 or length(v_client_id) > 80 then
      raise exception 'El identificador de cobro no es válido';
    end if;
    perform pg_advisory_xact_lock(hashtext(v_biz::text || ':' || v_client_id));

    select * into v_sale
    from public.sales
    where client_id = v_client_id
      and business_id = v_biz;

    if found then
      return public.sale_checkout_payload(v_sale, v_staff_id);
    end if;
  end if;

  v_require_shift := public.cash_shifts_required();

  if v_require_shift then
    select id into v_shift_id
    from public.cash_shifts
    where status = 'open'
      and business_id = v_biz
    order by opened_at desc
    limit 1;

    if v_shift_id is null then
      raise exception 'Tenés que abrir la caja antes de cobrar';
    end if;
  else
    v_shift_id := null;
  end if;

  if p_payment_method not in ('efectivo', 'debito', 'credito', 'transferencia') then
    raise exception 'Medio de pago inválido';
  end if;

  if p_items is null or jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) = 0 then
    raise exception 'El ticket está vacío';
  end if;

  for v_item in select * from jsonb_array_elements(p_items)
  loop
    v_quantity := (v_item ->> 'quantity')::integer;
    if v_quantity is null or v_quantity <= 0 then
      raise exception 'Cantidad inválida';
    end if;

    select * into v_product
    from public.products
    where id = (v_item ->> 'product_id')::uuid
      and business_id = v_biz
    for update;

    if not found then
      raise exception 'Hay un producto del ticket que ya no está en el catálogo';
    end if;

    if v_product.stock < v_quantity then
      raise exception 'No alcanza el stock de %', v_product.name;
    end if;

    update public.products
    set stock = stock - v_quantity
    where id = v_product.id;

    v_subtotal := v_subtotal + round(v_product.price * v_quantity, 2);
    v_items := v_items || jsonb_build_array(
      jsonb_build_object(
        'product_id', v_product.id,
        'barcode', v_product.barcode,
        'name', v_product.name,
        'unit_price', v_product.price,
        'quantity', v_quantity
      )
    );
  end loop;

  v_subtotal := round(v_subtotal, 2);

  v_has_amount := p_discount_amount is not null and p_discount_amount > 0;
  v_has_percent := p_discount_percent is not null and p_discount_percent > 0;

  if v_has_amount and v_has_percent then
    raise exception 'Usá descuento por porcentaje o por monto, no los dos';
  end if;

  if v_has_amount or v_has_percent then
    if not public.discounts_enabled() then
      raise exception 'Los descuentos están deshabilitados';
    end if;

    if v_has_percent then
      if p_discount_percent > 100 then
        raise exception 'El descuento no puede superar el 100%%';
      end if;
      v_discount_percent := round(p_discount_percent, 2);
      v_discount := round(v_subtotal * v_discount_percent / 100.0, 2);
    else
      v_discount := round(p_discount_amount, 2);
      if v_discount > v_subtotal then
        raise exception 'El descuento no puede ser mayor que el subtotal';
      end if;
      if v_subtotal > 0 then
        v_discount_percent := round((v_discount / v_subtotal) * 100.0, 2);
      else
        v_discount_percent := 0;
      end if;
    end if;

    if v_discount > v_subtotal then
      v_discount := v_subtotal;
    end if;

    if v_subtotal > 0 then
      v_effective_pct := round((v_discount / v_subtotal) * 100.0, 4);
    else
      v_effective_pct := 0;
    end if;

    v_max_pct := public.max_discount_percent();
    v_pin_above := public.require_pin_above_percent();

    if v_effective_pct > v_max_pct then
      raise exception 'El descuento supera el máximo permitido (%)%%', v_max_pct;
    end if;

    if v_effective_pct > v_pin_above then
      if public.current_staff_role() = 'admin' then
        v_authorized_by := v_staff_id;
      else
        if p_admin_pin is null or trim(p_admin_pin) = '' then
          raise exception 'Este descuento requiere PIN de administrador';
        end if;
        v_authorized_by := public.verify_admin_pin(p_admin_pin);
      end if;
    end if;
  else
    v_discount := 0;
    v_discount_percent := null;
  end if;

  v_total := round(v_subtotal - v_discount, 2);
  if v_total < 0 then
    v_total := 0;
  end if;

  if p_payment_method = 'efectivo' then
    if p_amount_received is null or p_amount_received < v_total then
      raise exception 'El monto recibido no alcanza';
    end if;
    v_change := round(p_amount_received - v_total, 2);
  else
    p_amount_received := null;
    v_change := null;
  end if;

  insert into public.sales (
    business_id,
    total,
    subtotal,
    discount_amount,
    discount_percent,
    discount_authorized_by,
    payment_method,
    amount_received,
    change_amount,
    shift_id,
    client_id
  )
  values (
    v_biz,
    v_total,
    v_subtotal,
    v_discount,
    v_discount_percent,
    v_authorized_by,
    p_payment_method,
    p_amount_received,
    v_change,
    v_shift_id,
    v_client_id
  )
  returning * into v_sale;

  insert into public.sale_items (sale_id, product_id, barcode, name, unit_price, quantity)
  select
    v_sale.id,
    (item ->> 'product_id')::uuid,
    item ->> 'barcode',
    item ->> 'name',
    (item ->> 'unit_price')::numeric,
    (item ->> 'quantity')::integer
  from jsonb_array_elements(v_items) as item;

  return jsonb_build_object(
    'id', v_sale.id,
    'number', v_sale.number,
    'created_at', v_sale.created_at,
    'total', v_sale.total,
    'subtotal', v_sale.subtotal,
    'discount_amount', v_sale.discount_amount,
    'discount_percent', v_sale.discount_percent,
    'discount_authorized_by', v_sale.discount_authorized_by,
    'payment_method', v_sale.payment_method,
    'amount_received', v_sale.amount_received,
    'change_amount', v_sale.change_amount,
    'shift_id', v_sale.shift_id,
    'client_id', v_sale.client_id,
    'items', v_items,
    'staff_id', v_staff_id,
    'replayed', false
  );
end;
$$;


create or replace function public.adjust_stock(
  p_product_id uuid,
  p_kind text,
  p_quantity integer,
  p_reason text default null
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_admin uuid;
  v_biz uuid;
  v_admin_name text;
  v_product public.products%rowtype;
  v_kind public.stock_movement_kind;
  v_reason text;
  v_before integer;
  v_after integer;
  v_row public.stock_movements%rowtype;
begin
  v_admin := public.require_admin();
  v_biz := public.require_business();

  select name into v_admin_name
  from public.staff
  where id = v_admin;

  if p_kind is null or p_kind not in ('entrada', 'merma') then
    raise exception 'El tipo de ajuste tiene que ser entrada o merma';
  end if;
  v_kind := p_kind::public.stock_movement_kind;

  if p_quantity is null or p_quantity <= 0 then
    raise exception 'La cantidad tiene que ser un entero mayor a 0';
  end if;
  if p_quantity > 999999 then
    raise exception 'La cantidad es demasiado grande';
  end if;

  v_reason := nullif(trim(coalesce(p_reason, '')), '');
  if v_kind = 'merma' then
    if v_reason is null or length(v_reason) < 3 then
      raise exception 'Ingresá un motivo de al menos 3 caracteres';
    end if;
  end if;
  if v_reason is not null and length(v_reason) > 200 then
    raise exception 'El motivo es demasiado largo';
  end if;

  select * into v_product
  from public.products
  where id = p_product_id
    and business_id = v_biz
  for update;

  if v_product.id is null then
    raise exception 'No se encontró el producto';
  end if;

  v_before := v_product.stock;

  if v_kind = 'entrada' then
    v_after := v_before + p_quantity;
  else
    if v_before < p_quantity then
      raise exception 'No alcanza el stock de % (hay %)', v_product.name, v_before;
    end if;
    v_after := v_before - p_quantity;
  end if;

  update public.products
  set stock = v_after
  where id = v_product.id;

  insert into public.stock_movements (
    business_id,
    product_id,
    product_name,
    product_barcode,
    kind,
    quantity,
    stock_before,
    stock_after,
    reason,
    source,
    created_by
  )
  values (
    v_biz,
    v_product.id,
    v_product.name,
    v_product.barcode,
    v_kind,
    p_quantity,
    v_before,
    v_after,
    v_reason,
    'ajuste',
    v_admin
  )
  returning * into v_row;

  return jsonb_build_object(
    'id', v_row.id,
    'product_id', v_row.product_id,
    'product_name', v_row.product_name,
    'product_barcode', v_row.product_barcode,
    'kind', v_row.kind,
    'quantity', v_row.quantity,
    'stock_before', v_row.stock_before,
    'stock_after', v_row.stock_after,
    'reason', v_row.reason,
    'source', v_row.source,
    'created_at', v_row.created_at,
    'created_by', jsonb_build_object(
      'id', v_admin,
      'name', coalesce(v_admin_name, '')
    )
  );
end;
$$;

create or replace function public.list_stock_movements(
  p_product_id uuid default null,
  p_limit integer default 50
)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_limit integer;
  v_result jsonb;
  v_biz uuid;
begin
  perform public.require_staff();
  v_biz := public.require_business();
  v_limit := greatest(1, least(coalesce(p_limit, 50), 200));

  select coalesce(
    jsonb_agg(
      jsonb_build_object(
        'id', m.id,
        'product_id', m.product_id,
        'product_name', m.product_name,
        'product_barcode', m.product_barcode,
        'kind', m.kind,
        'quantity', m.quantity,
        'stock_before', m.stock_before,
        'stock_after', m.stock_after,
        'reason', m.reason,
        'source', coalesce(m.source, 'ajuste'),
        'created_at', m.created_at,
        'created_by', jsonb_build_object(
          'id', s.id,
          'name', coalesce(s.name, '')
        )
      )
      order by m.created_at desc
    ),
    '[]'::jsonb
  )
  into v_result
  from (
    select *
    from public.stock_movements
    where business_id = v_biz
      and (p_product_id is null or product_id = p_product_id)
    order by created_at desc
    limit v_limit
  ) m
  left join public.staff s on s.id = m.created_by;

  return v_result;
end;
$$;

create or replace function public.apply_inventory_count(
  p_counts jsonb,
  p_reason text
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_admin uuid;
  v_biz uuid;
  v_admin_name text;
  v_reason text;
  v_item jsonb;
  v_product public.products%rowtype;
  v_counted integer;
  v_before integer;
  v_after integer;
  v_delta integer;
  v_kind public.stock_movement_kind;
  v_row public.stock_movements%rowtype;
  v_movements jsonb := '[]'::jsonb;
  v_counted_n integer := 0;
  v_adjusted_n integer := 0;
  v_unchanged_n integer := 0;
begin
  v_admin := public.require_admin();
  v_biz := public.require_business();

  select name into v_admin_name
  from public.staff
  where id = v_admin;

  v_reason := trim(coalesce(p_reason, ''));
  if length(v_reason) < 3 then
    raise exception 'Ingresá un motivo de al menos 3 caracteres';
  end if;
  if length(v_reason) > 200 then
    raise exception 'El motivo es demasiado largo';
  end if;

  if p_counts is null or jsonb_typeof(p_counts) <> 'array' or jsonb_array_length(p_counts) = 0 then
    raise exception 'No hay productos contados para aplicar';
  end if;

  for v_item in select * from jsonb_array_elements(p_counts)
  loop
    v_counted_n := v_counted_n + 1;
    v_counted := (v_item ->> 'counted')::integer;

    if v_counted is null or v_counted < 0 then
      raise exception 'El conteo tiene que ser un entero de 0 para arriba';
    end if;
    if v_counted > 999999 then
      raise exception 'El conteo es demasiado grande';
    end if;

    select * into v_product
    from public.products
    where id = (v_item ->> 'product_id')::uuid
      and business_id = v_biz
    for update;

    if not found then
      raise exception 'Hay un producto del conteo que ya no está en el catálogo';
    end if;

    v_before := v_product.stock;
    v_after := v_counted;

    if v_after = v_before then
      v_unchanged_n := v_unchanged_n + 1;
      continue;
    end if;

    v_delta := abs(v_after - v_before);
    if v_after > v_before then
      v_kind := 'entrada';
    else
      v_kind := 'merma';
    end if;

    update public.products
    set stock = v_after
    where id = v_product.id;

    insert into public.stock_movements (
      business_id,
      product_id,
      product_name,
      product_barcode,
      kind,
      quantity,
      stock_before,
      stock_after,
      reason,
      source,
      created_by
    )
    values (
      v_biz,
      v_product.id,
      v_product.name,
      v_product.barcode,
      v_kind,
      v_delta,
      v_before,
      v_after,
      v_reason,
      'inventario',
      v_admin
    )
    returning * into v_row;

    v_adjusted_n := v_adjusted_n + 1;
    v_movements := v_movements || jsonb_build_array(
      jsonb_build_object(
        'id', v_row.id,
        'product_id', v_row.product_id,
        'product_name', v_row.product_name,
        'product_barcode', v_row.product_barcode,
        'kind', v_row.kind,
        'quantity', v_row.quantity,
        'stock_before', v_row.stock_before,
        'stock_after', v_row.stock_after,
        'reason', v_row.reason,
        'source', v_row.source,
        'created_at', v_row.created_at,
        'created_by', jsonb_build_object(
          'id', v_admin,
          'name', coalesce(v_admin_name, '')
        )
      )
    );
  end loop;

  return jsonb_build_object(
    'counted', v_counted_n,
    'adjusted', v_adjusted_n,
    'unchanged', v_unchanged_n,
    'reason', v_reason,
    'movements', v_movements
  );
end;
$$;

-- =============================================================================
-- RLS
-- =============================================================================

alter table public.businesses enable row level security;

drop policy if exists businesses_select on public.businesses;
create policy businesses_select on public.businesses
  for select to anon, authenticated
  using (id = public.current_business_id());

drop policy if exists businesses_write on public.businesses;
create policy businesses_write on public.businesses
  for all to anon, authenticated
  using (false)
  with check (false);

drop policy if exists products_select on public.products;
drop policy if exists products_write on public.products;
create policy products_select on public.products
  for select to anon, authenticated
  using (
    public.current_staff_id() is not null
    and business_id = public.current_business_id()
  );
create policy products_write on public.products
  for all to anon, authenticated
  using (
    public.current_staff_role() = 'admin'
    and business_id = public.current_business_id()
  )
  with check (
    public.current_staff_role() = 'admin'
    and business_id = public.current_business_id()
  );

drop policy if exists sales_select on public.sales;
drop policy if exists sales_insert on public.sales;
create policy sales_select on public.sales
  for select to anon, authenticated
  using (
    public.current_staff_id() is not null
    and business_id = public.current_business_id()
  );
create policy sales_insert on public.sales
  for insert to anon, authenticated
  with check (
    public.current_staff_id() is not null
    and business_id = public.current_business_id()
  );

drop policy if exists sale_items_select on public.sale_items;
drop policy if exists sale_items_insert on public.sale_items;
create policy sale_items_select on public.sale_items
  for select to anon, authenticated
  using (
    public.current_staff_id() is not null
    and exists (
      select 1 from public.sales s
      where s.id = sale_id
        and s.business_id = public.current_business_id()
    )
  );
create policy sale_items_insert on public.sale_items
  for insert to anon, authenticated
  with check (
    public.current_staff_id() is not null
    and exists (
      select 1 from public.sales s
      where s.id = sale_id
        and s.business_id = public.current_business_id()
    )
  );

drop policy if exists pos_settings_select on public.pos_settings;
drop policy if exists pos_settings_write on public.pos_settings;
drop policy if exists pos_settings_all on public.pos_settings;
create policy pos_settings_select on public.pos_settings
  for select to anon, authenticated
  using (
    public.current_staff_id() is not null
    and business_id = public.current_business_id()
  );
create policy pos_settings_write on public.pos_settings
  for all to anon, authenticated
  using (
    public.current_staff_role() = 'admin'
    and business_id = public.current_business_id()
  )
  with check (
    public.current_staff_role() = 'admin'
    and business_id = public.current_business_id()
  );

drop policy if exists cash_shifts_select on public.cash_shifts;
drop policy if exists cash_shifts_write on public.cash_shifts;
create policy cash_shifts_select on public.cash_shifts
  for select to anon, authenticated
  using (
    public.current_staff_id() is not null
    and business_id = public.current_business_id()
  );
create policy cash_shifts_write on public.cash_shifts
  for all to anon, authenticated
  using (false)
  with check (false);

drop policy if exists stock_movements_select on public.stock_movements;
drop policy if exists stock_movements_write on public.stock_movements;
create policy stock_movements_select on public.stock_movements
  for select to anon, authenticated
  using (
    public.current_staff_id() is not null
    and business_id = public.current_business_id()
  );
create policy stock_movements_write on public.stock_movements
  for all to anon, authenticated
  using (false)
  with check (false);

grant select on public.businesses to anon, authenticated;

revoke all on function public.normalize_business_code(text) from public;
revoke all on function public.current_business_id() from public;
revoke all on function public.require_business() from public;
revoke all on function public.resolve_business(text) from public;
revoke all on function public.list_staff_for_login(text) from public;
revoke all on function public.create_business(text, text, text, text) from public;
revoke all on function public.create_first_admin(text, text) from public;
revoke all on function public.staff_login(uuid, text) from public;
revoke all on function public.staff_me() from public;
revoke all on function public.staff_list_admin() from public;
revoke all on function public.staff_upsert(uuid, text, text, text, boolean) from public;
revoke all on function public.checkout_sale(jsonb, text, numeric, numeric, numeric, text, text) from public;
revoke all on function public.shift_current() from public;
revoke all on function public.shift_open(numeric) from public;
revoke all on function public.shift_close(numeric, text) from public;
revoke all on function public.shift_list(integer) from public;
revoke all on function public.void_sale(uuid, text) from public;
revoke all on function public.adjust_stock(uuid, text, integer, text) from public;
revoke all on function public.list_stock_movements(uuid, integer) from public;
revoke all on function public.apply_inventory_count(jsonb, text) from public;
revoke all on function public.cash_shifts_required() from public;
revoke all on function public.verify_admin_pin(text) from public;

grant execute on function public.normalize_business_code(text) to anon, authenticated;
grant execute on function public.current_business_id() to anon, authenticated;
grant execute on function public.require_business() to anon, authenticated;
grant execute on function public.resolve_business(text) to anon, authenticated;
grant execute on function public.list_staff_for_login(text) to anon, authenticated;
grant execute on function public.create_business(text, text, text, text) to anon, authenticated;
grant execute on function public.create_first_admin(text, text) to anon, authenticated;
grant execute on function public.staff_login(uuid, text) to anon, authenticated;
grant execute on function public.staff_me() to anon, authenticated;
grant execute on function public.staff_list_admin() to anon, authenticated;
grant execute on function public.staff_upsert(uuid, text, text, text, boolean) to anon, authenticated;
grant execute on function public.checkout_sale(jsonb, text, numeric, numeric, numeric, text, text) to anon, authenticated;
grant execute on function public.shift_current() to anon, authenticated;
grant execute on function public.shift_open(numeric) to anon, authenticated;
grant execute on function public.shift_close(numeric, text) to anon, authenticated;
grant execute on function public.shift_list(integer) to anon, authenticated;
grant execute on function public.void_sale(uuid, text) to anon, authenticated;
grant execute on function public.adjust_stock(uuid, text, integer, text) to anon, authenticated;
grant execute on function public.list_stock_movements(uuid, integer) to anon, authenticated;
grant execute on function public.apply_inventory_count(jsonb, text) to anon, authenticated;
grant execute on function public.cash_shifts_required() to anon, authenticated;
grant execute on function public.verify_admin_pin(text) to anon, authenticated;


-- <<< END 012_businesses.sql

-- >>> BEGIN 013_pin_reset_email.sql
-- Email de recuperación del admin + reset de PIN (Resend vía Edge Function).
-- Pegá este archivo en Supabase → SQL Editor → Run (después de 012).

alter table public.businesses
  add column if not exists email text;

alter table public.staff
  add column if not exists email text;

alter table public.staff
  add column if not exists pin_reset_at timestamptz;

do $$
begin
  if not exists (
    select 1 from pg_constraint where conname = 'businesses_email_format'
  ) then
    alter table public.businesses
      add constraint businesses_email_format
      check (
        email is null
        or email ~* '^[A-Z0-9._%+\-]+@[A-Z0-9.\-]+\.[A-Z]{2,}$'
      );
  end if;

  if not exists (
    select 1 from pg_constraint where conname = 'staff_email_format'
  ) then
    alter table public.staff
      add constraint staff_email_format
      check (
        email is null
        or email ~* '^[A-Z0-9._%+\-]+@[A-Z0-9.\-]+\.[A-Z]{2,}$'
      );
  end if;
end $$;

create or replace function public.normalize_email(p_email text)
returns text
language plpgsql
immutable
as $$
declare
  v_email text;
begin
  v_email := lower(trim(coalesce(p_email, '')));
  if v_email = '' then
    return null;
  end if;
  if v_email !~ '^[a-z0-9._%+\-]+@[a-z0-9.\-]+\.[a-z]{2,}$' then
    raise exception 'Ingresá un email válido';
  end if;
  if length(v_email) > 160 then
    raise exception 'El email es demasiado largo';
  end if;
  return v_email;
end;
$$;

-- Firma nueva: email opcional del admin (= email del negocio).
drop function if exists public.create_business(text, text, text, text);

create or replace function public.create_business(
  p_code text,
  p_name text,
  p_admin_name text,
  p_pin text,
  p_email text default null
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_code text;
  v_biz_name text;
  v_admin_name text;
  v_email text;
  v_business public.businesses;
  v_staff public.staff;
  v_token uuid;
  v_expires timestamptz := now() + interval '12 hours';
begin
  v_code := public.normalize_business_code(p_code);
  if v_code is null or length(v_code) < 3 or length(v_code) > 16 then
    raise exception 'El código del negocio tiene que tener entre 3 y 16 letras o números';
  end if;

  v_biz_name := trim(coalesce(p_name, ''));
  if v_biz_name = '' or length(v_biz_name) > 80 then
    raise exception 'Ingresá un nombre de negocio válido';
  end if;

  v_admin_name := trim(coalesce(p_admin_name, ''));
  if v_admin_name = '' or length(v_admin_name) > 60 then
    raise exception 'Ingresá un nombre válido';
  end if;

  v_email := public.normalize_email(p_email);
  perform public.validate_staff_pin(p_pin);

  if exists (select 1 from public.businesses where code = v_code) then
    raise exception 'Ya existe un negocio con ese código';
  end if;

  insert into public.businesses (code, name, email)
  values (v_code, v_biz_name, v_email)
  returning * into v_business;

  insert into public.pos_settings (business_id, data)
  values (v_business.id, public.default_pos_settings_data(v_biz_name));

  insert into public.staff (business_id, name, role, pin_hash, active, email)
  values (v_business.id, v_admin_name, 'admin', public.hash_staff_pin(p_pin), true, v_email)
  returning * into v_staff;

  insert into public.staff_sessions (staff_id, expires_at)
  values (v_staff.id, v_expires)
  returning token into v_token;

  return public.staff_session_payload(v_token, v_expires, v_staff);
end;
$$;

-- Solo service_role (Edge Function). Genera PIN nuevo y lo devuelve en claro una vez.
create or replace function public.prepare_staff_pin_reset(
  p_business_code text,
  p_staff_id uuid
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_code text;
  v_business public.businesses;
  v_staff public.staff;
  v_email text;
  v_pin text;
  v_digits text := '0123456789';
  v_i integer;
begin
  v_code := public.normalize_business_code(p_business_code);
  if v_code is null or length(v_code) < 3 then
    raise exception 'Código de negocio inválido';
  end if;

  if p_staff_id is null then
    raise exception 'Usuario no encontrado';
  end if;

  select * into v_business
  from public.businesses
  where code = v_code;

  if v_business.id is null then
    raise exception 'No encontramos un negocio con ese código';
  end if;

  select * into v_staff
  from public.staff
  where id = p_staff_id
    and business_id = v_business.id
    and active;

  if v_staff.id is null then
    raise exception 'Usuario no encontrado';
  end if;

  if v_staff.role is distinct from 'admin' then
    raise exception 'Solo se puede recuperar el PIN de un administrador';
  end if;

  v_email := coalesce(nullif(trim(v_staff.email), ''), nullif(trim(v_business.email), ''));
  if v_email is null or v_email = '' then
    raise exception 'Este negocio no tiene email de recuperación';
  end if;
  v_email := lower(v_email);

  if v_staff.pin_reset_at is not null and v_staff.pin_reset_at > now() - interval '2 minutes' then
    raise exception 'Ya pediste un PIN hace poco. Esperá un momento e intentá de nuevo';
  end if;

  v_pin := '';
  for v_i in 1..6 loop
    v_pin := v_pin || substr(v_digits, 1 + floor(random() * 10)::integer, 1);
  end loop;

  update public.staff
  set
    pin_hash = public.hash_staff_pin(v_pin),
    pin_reset_at = now(),
    email = coalesce(email, v_email),
    updated_at = now()
  where id = v_staff.id;

  update public.businesses
  set email = coalesce(email, v_email)
  where id = v_business.id;

  delete from public.staff_sessions where staff_id = v_staff.id;

  return jsonb_build_object(
    'email', v_email,
    'business_name', v_business.name,
    'business_code', v_business.code,
    'staff_name', v_staff.name,
    'pin', v_pin
  );
end;
$$;

revoke all on function public.normalize_email(text) from public;
revoke all on function public.create_business(text, text, text, text, text) from public;
revoke all on function public.prepare_staff_pin_reset(text, uuid) from public;

grant execute on function public.normalize_email(text) to anon, authenticated;
grant execute on function public.create_business(text, text, text, text, text) to anon, authenticated;

-- Solo la Edge Function con service role puede preparar el reset (incluye el PIN en claro).
revoke all on function public.prepare_staff_pin_reset(text, uuid) from anon, authenticated;
grant execute on function public.prepare_staff_pin_reset(text, uuid) to service_role;

-- <<< END 013_pin_reset_email.sql

-- >>> BEGIN 014_cashier_permissions.sql
-- Permisos configurables del cajero (por negocio, en pos_settings.data.cashierPermissions).
-- Pegá este archivo en Supabase → SQL Editor → Run (después de 013).

create or replace function public.cashier_permission(p_key text)
returns boolean
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_biz uuid := public.current_business_id();
  v_raw jsonb;
  v_value boolean;
begin
  if v_biz is null then
    return false;
  end if;

  select data -> 'cashierPermissions' into v_raw
  from public.pos_settings
  where business_id = v_biz;

  if v_raw is null or jsonb_typeof(v_raw) <> 'object' then
    -- Defaults alineados con el cliente.
    return case p_key
      when 'caja' then true
      when 'ventas' then true
      when 'anularVentas' then false
      when 'turnos' then true
      when 'reportes' then true
      when 'productosVer' then false
      when 'productosEditar' then false
      when 'stock' then false
      when 'inventario' then false
      when 'config' then false
      else false
    end;
  end if;

  if p_key = 'productosVer' then
    return coalesce((v_raw ->> 'productosVer')::boolean, false)
        or coalesce((v_raw ->> 'productosEditar')::boolean, false);
  end if;

  if p_key = 'ventas' then
    return coalesce((v_raw ->> 'ventas')::boolean, false)
        or coalesce((v_raw ->> 'anularVentas')::boolean, false);
  end if;

  begin
    v_value := (v_raw ->> p_key)::boolean;
  exception
    when others then
      v_value := null;
  end;

  if v_value is null then
    return case p_key
      when 'caja' then true
      when 'ventas' then true
      when 'turnos' then true
      when 'reportes' then true
      else false
    end;
  end if;

  return v_value;
end;
$$;

create or replace function public.staff_allows(p_key text)
returns boolean
language plpgsql
stable
security definer
set search_path = public
as $$
begin
  if public.current_staff_id() is null then
    return false;
  end if;
  if public.current_staff_role() = 'admin' then
    return true;
  end if;
  return public.cashier_permission(p_key);
end;
$$;

create or replace function public.require_staff_allows(p_key text)
returns uuid
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_id uuid;
begin
  v_id := public.require_staff();
  if not public.staff_allows(p_key) then
    raise exception 'No tenés permiso para hacer eso';
  end if;
  return v_id;
end;
$$;

-- Guardado de settings: admin todo; cajero con config no toca cashierPermissions.
create or replace function public.save_pos_settings(p_data jsonb)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_biz uuid;
  v_existing jsonb;
  v_next jsonb;
  v_perms jsonb;
begin
  perform public.require_staff();
  v_biz := public.require_business();

  if not public.staff_allows('config') then
    raise exception 'No tenés permiso para cambiar la configuración';
  end if;

  if p_data is null or jsonb_typeof(p_data) <> 'object' then
    raise exception 'Configuración inválida';
  end if;

  select data into v_existing
  from public.pos_settings
  where business_id = v_biz;

  if public.current_staff_role() = 'admin' then
    v_next := p_data;
  else
    v_perms := coalesce(v_existing -> 'cashierPermissions', '{}'::jsonb);
    v_next := p_data - 'cashierPermissions';
    v_next := jsonb_set(v_next, '{cashierPermissions}', v_perms, true);
  end if;

  insert into public.pos_settings (business_id, data)
  values (v_biz, v_next)
  on conflict (business_id) do update
  set data = excluded.data, updated_at = now()
  returning data into v_next;

  return v_next;
end;
$$;

-- RLS sales: ver historial
drop policy if exists sales_select on public.sales;
create policy sales_select on public.sales
  for select to anon, authenticated
  using (
    public.current_staff_id() is not null
    and business_id = public.current_business_id()
    and public.staff_allows('ventas')
  );

drop policy if exists sale_items_select on public.sale_items;
create policy sale_items_select on public.sale_items
  for select to anon, authenticated
  using (
    public.current_staff_id() is not null
    and exists (
      select 1 from public.sales s
      where s.id = sale_id
        and s.business_id = public.current_business_id()
        and public.staff_allows('ventas')
    )
  );

-- RLS productos
drop policy if exists products_select on public.products;
drop policy if exists products_write on public.products;

-- Lectura del catálogo: hace falta para cobrar aunque no entre a Productos.
create policy products_select on public.products
  for select to anon, authenticated
  using (
    public.current_staff_id() is not null
    and business_id = public.current_business_id()
  );

create policy products_write on public.products
  for all to anon, authenticated
  using (
    business_id = public.current_business_id()
    and public.staff_allows('productosEditar')
  )
  with check (
    business_id = public.current_business_id()
    and public.staff_allows('productosEditar')
  );

-- void_sale
create or replace function public.void_sale(p_sale_id uuid, p_reason text)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_staff uuid;
  v_biz uuid;
  v_sale public.sales%rowtype;
  v_reason text;
  v_item record;
begin
  v_staff := public.require_staff_allows('anularVentas');
  v_biz := public.require_business();
  v_reason := trim(coalesce(p_reason, ''));

  if length(v_reason) < 3 then
    raise exception 'Ingresá un motivo de al menos 3 caracteres';
  end if;
  if length(v_reason) > 200 then
    raise exception 'El motivo es demasiado largo';
  end if;

  select * into v_sale
  from public.sales
  where id = p_sale_id
    and business_id = v_biz
  for update;

  if v_sale.id is null then
    raise exception 'No se encontró el ticket';
  end if;

  if v_sale.status = 'voided' then
    raise exception 'Ese ticket ya está anulado';
  end if;

  for v_item in
    select product_id, quantity
    from public.sale_items
    where sale_id = v_sale.id
      and product_id is not null
  loop
    update public.products
    set stock = stock + v_item.quantity
    where id = v_item.product_id
      and business_id = v_biz;
  end loop;

  update public.sales
  set
    status = 'voided',
    voided_at = now(),
    voided_by = v_staff,
    void_reason = v_reason
  where id = v_sale.id
  returning * into v_sale;

  return jsonb_build_object(
    'id', v_sale.id,
    'number', v_sale.number,
    'status', v_sale.status,
    'voided_at', v_sale.voided_at,
    'void_reason', v_sale.void_reason,
    'voided_by', v_staff
  );
end;
$$;

-- Shifts
create or replace function public.shift_current()
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_shift public.cash_shifts;
  v_biz uuid;
begin
  perform public.require_staff_allows('turnos');
  v_biz := public.require_business();

  select * into v_shift
  from public.cash_shifts
  where status = 'open'
    and business_id = v_biz
  order by opened_at desc
  limit 1;

  if v_shift.id is null then
    return null;
  end if;

  return public.shift_payload(v_shift);
end;
$$;

create or replace function public.shift_open(p_opening_cash numeric)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_staff_id uuid;
  v_biz uuid;
  v_shift public.cash_shifts;
begin
  v_staff_id := public.require_staff_allows('turnos');
  v_biz := public.require_business();

  if p_opening_cash is null or p_opening_cash < 0 then
    raise exception 'Ingresá el efectivo inicial (0 o más)';
  end if;

  if exists (
    select 1 from public.cash_shifts
    where status = 'open' and business_id = v_biz
  ) then
    raise exception 'Ya hay una caja abierta';
  end if;

  insert into public.cash_shifts (business_id, opened_by, opening_cash, status)
  values (v_biz, v_staff_id, round(p_opening_cash, 2), 'open')
  returning * into v_shift;

  return public.shift_payload(v_shift);
end;
$$;

create or replace function public.shift_close(p_closing_cash numeric, p_notes text default null)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_staff_id uuid;
  v_biz uuid;
  v_shift public.cash_shifts;
  v_totals jsonb;
  v_expected numeric(12, 2);
  v_difference numeric(12, 2);
  v_notes text;
begin
  v_staff_id := public.require_staff_allows('turnos');
  v_biz := public.require_business();

  if p_closing_cash is null or p_closing_cash < 0 then
    raise exception 'Ingresá el efectivo contado (0 o más)';
  end if;

  select * into v_shift
  from public.cash_shifts
  where status = 'open'
    and business_id = v_biz
  for update;

  if v_shift.id is null then
    raise exception 'No hay una caja abierta';
  end if;

  v_totals := public.shift_totals(v_shift.id);
  v_expected := round(v_shift.opening_cash + coalesce((v_totals ->> 'efectivo')::numeric, 0), 2);
  v_difference := round(p_closing_cash - v_expected, 2);
  v_notes := nullif(trim(coalesce(p_notes, '')), '');

  update public.cash_shifts
  set
    status = 'closed',
    closed_at = now(),
    closed_by = v_staff_id,
    closing_cash = round(p_closing_cash, 2),
    expected_cash = v_expected,
    cash_difference = v_difference,
    notes = v_notes
  where id = v_shift.id
  returning * into v_shift;

  return public.shift_payload(v_shift);
end;
$$;

create or replace function public.shift_list(p_limit integer default 30)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_limit integer := greatest(1, least(coalesce(p_limit, 30), 100));
  v_biz uuid;
begin
  perform public.require_staff_allows('turnos');
  v_biz := public.require_business();

  return coalesce(
    (
      select jsonb_agg(payload order by opened_at desc)
      from (
        select public.shift_payload(cs.*) as payload, cs.opened_at
        from public.cash_shifts cs
        where cs.business_id = v_biz
        order by cs.opened_at desc
        limit v_limit
      ) listed
    ),
    '[]'::jsonb
  );
end;
$$;

-- Stock / inventario: exigir permiso al inicio (reusa cuerpos actuales vía wrapper mínimo)
create or replace function public.adjust_stock(
  p_product_id uuid,
  p_kind text,
  p_quantity integer,
  p_reason text default null
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_admin uuid;
  v_biz uuid;
  v_admin_name text;
  v_product public.products%rowtype;
  v_kind public.stock_movement_kind;
  v_reason text;
  v_before integer;
  v_after integer;
  v_row public.stock_movements%rowtype;
begin
  v_admin := public.require_staff_allows('stock');
  v_biz := public.require_business();

  select name into v_admin_name from public.staff where id = v_admin;

  if p_kind is null or p_kind not in ('entrada', 'merma') then
    raise exception 'El tipo de ajuste tiene que ser entrada o merma';
  end if;
  v_kind := p_kind::public.stock_movement_kind;

  if p_quantity is null or p_quantity <= 0 then
    raise exception 'La cantidad tiene que ser un entero mayor a 0';
  end if;
  if p_quantity > 999999 then
    raise exception 'La cantidad es demasiado grande';
  end if;

  v_reason := nullif(trim(coalesce(p_reason, '')), '');
  if v_kind = 'merma' then
    if v_reason is null or length(v_reason) < 3 then
      raise exception 'Ingresá un motivo de al menos 3 caracteres';
    end if;
  end if;
  if v_reason is not null and length(v_reason) > 200 then
    raise exception 'El motivo es demasiado largo';
  end if;

  select * into v_product
  from public.products
  where id = p_product_id and business_id = v_biz
  for update;

  if v_product.id is null then
    raise exception 'No se encontró el producto';
  end if;

  v_before := v_product.stock;
  if v_kind = 'entrada' then
    v_after := v_before + p_quantity;
  else
    if v_before < p_quantity then
      raise exception 'No alcanza el stock de % (hay %)', v_product.name, v_before;
    end if;
    v_after := v_before - p_quantity;
  end if;

  update public.products set stock = v_after where id = v_product.id;

  insert into public.stock_movements (
    business_id, product_id, product_name, product_barcode, kind, quantity,
    stock_before, stock_after, reason, source, created_by
  )
  values (
    v_biz, v_product.id, v_product.name, v_product.barcode, v_kind, p_quantity,
    v_before, v_after, v_reason, 'ajuste', v_admin
  )
  returning * into v_row;

  return jsonb_build_object(
    'id', v_row.id,
    'product_id', v_row.product_id,
    'product_name', v_row.product_name,
    'product_barcode', v_row.product_barcode,
    'kind', v_row.kind,
    'quantity', v_row.quantity,
    'stock_before', v_row.stock_before,
    'stock_after', v_row.stock_after,
    'reason', v_row.reason,
    'source', v_row.source,
    'created_at', v_row.created_at,
    'created_by', jsonb_build_object('id', v_admin, 'name', coalesce(v_admin_name, ''))
  );
end;
$$;

create or replace function public.apply_inventory_count(p_counts jsonb, p_reason text)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_admin uuid;
  v_biz uuid;
  v_admin_name text;
  v_reason text;
  v_item jsonb;
  v_product public.products%rowtype;
  v_counted integer;
  v_before integer;
  v_after integer;
  v_delta integer;
  v_kind public.stock_movement_kind;
  v_row public.stock_movements%rowtype;
  v_movements jsonb := '[]'::jsonb;
  v_counted_n integer := 0;
  v_adjusted_n integer := 0;
  v_unchanged_n integer := 0;
begin
  v_admin := public.require_staff_allows('inventario');
  v_biz := public.require_business();
  select name into v_admin_name from public.staff where id = v_admin;

  v_reason := trim(coalesce(p_reason, ''));
  if length(v_reason) < 3 then
    raise exception 'Ingresá un motivo de al menos 3 caracteres';
  end if;
  if length(v_reason) > 200 then
    raise exception 'El motivo es demasiado largo';
  end if;
  if p_counts is null or jsonb_typeof(p_counts) <> 'array' or jsonb_array_length(p_counts) = 0 then
    raise exception 'No hay productos contados para aplicar';
  end if;

  for v_item in select * from jsonb_array_elements(p_counts)
  loop
    v_counted_n := v_counted_n + 1;
    v_counted := (v_item ->> 'counted')::integer;
    if v_counted is null or v_counted < 0 then
      raise exception 'El conteo tiene que ser un entero de 0 para arriba';
    end if;
    if v_counted > 999999 then
      raise exception 'El conteo es demasiado grande';
    end if;

    select * into v_product
    from public.products
    where id = (v_item ->> 'product_id')::uuid and business_id = v_biz
    for update;

    if not found then
      raise exception 'Hay un producto del conteo que ya no está en el catálogo';
    end if;

    v_before := v_product.stock;
    v_after := v_counted;
    if v_after = v_before then
      v_unchanged_n := v_unchanged_n + 1;
      continue;
    end if;

    v_delta := abs(v_after - v_before);
    if v_after > v_before then v_kind := 'entrada'; else v_kind := 'merma'; end if;

    update public.products set stock = v_after where id = v_product.id;

    insert into public.stock_movements (
      business_id, product_id, product_name, product_barcode, kind, quantity,
      stock_before, stock_after, reason, source, created_by
    )
    values (
      v_biz, v_product.id, v_product.name, v_product.barcode, v_kind, v_delta,
      v_before, v_after, v_reason, 'inventario', v_admin
    )
    returning * into v_row;

    v_adjusted_n := v_adjusted_n + 1;
    v_movements := v_movements || jsonb_build_array(
      jsonb_build_object(
        'id', v_row.id,
        'product_id', v_row.product_id,
        'product_name', v_row.product_name,
        'product_barcode', v_row.product_barcode,
        'kind', v_row.kind,
        'quantity', v_row.quantity,
        'stock_before', v_row.stock_before,
        'stock_after', v_row.stock_after,
        'reason', v_row.reason,
        'source', v_row.source,
        'created_at', v_row.created_at,
        'created_by', jsonb_build_object('id', v_admin, 'name', coalesce(v_admin_name, ''))
      )
    );
  end loop;

  return jsonb_build_object(
    'counted', v_counted_n,
    'adjusted', v_adjusted_n,
    'unchanged', v_unchanged_n,
    'reason', v_reason,
    'movements', v_movements
  );
end;
$$;

-- Checkout exige permiso de caja
create or replace function public.checkout_sale(
  p_items jsonb,
  p_payment_method text,
  p_amount_received numeric default null,
  p_discount_amount numeric default null,
  p_discount_percent numeric default null,
  p_admin_pin text default null,
  p_client_id text default null
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_staff_id uuid;
  v_biz uuid;
  v_shift_id uuid;
  v_item jsonb;
  v_product public.products%rowtype;
  v_quantity integer;
  v_subtotal numeric(12, 2) := 0;
  v_discount numeric(12, 2) := 0;
  v_discount_percent numeric(5, 2) := null;
  v_total numeric(12, 2) := 0;
  v_change numeric(12, 2);
  v_sale public.sales%rowtype;
  v_items jsonb := '[]'::jsonb;
  v_require_shift boolean;
  v_has_amount boolean;
  v_has_percent boolean;
  v_effective_pct numeric(8, 4) := 0;
  v_max_pct numeric;
  v_pin_above numeric;
  v_authorized_by uuid := null;
  v_client_id text;
begin
  v_staff_id := public.require_staff_allows('caja');
  v_biz := public.require_business();

  v_client_id := nullif(trim(coalesce(p_client_id, '')), '');
  if v_client_id is not null then
    if length(v_client_id) < 8 or length(v_client_id) > 80 then
      raise exception 'El identificador de cobro no es válido';
    end if;
    perform pg_advisory_xact_lock(hashtext(v_biz::text || ':' || v_client_id));

    select * into v_sale
    from public.sales
    where client_id = v_client_id and business_id = v_biz;

    if found then
      return public.sale_checkout_payload(v_sale, v_staff_id);
    end if;
  end if;

  v_require_shift := public.cash_shifts_required();
  if v_require_shift then
    select id into v_shift_id
    from public.cash_shifts
    where status = 'open' and business_id = v_biz
    order by opened_at desc
    limit 1;
    if v_shift_id is null then
      raise exception 'Tenés que abrir la caja antes de cobrar';
    end if;
  else
    v_shift_id := null;
  end if;

  if p_payment_method not in ('efectivo', 'debito', 'credito', 'transferencia') then
    raise exception 'Medio de pago inválido';
  end if;
  if p_items is null or jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) = 0 then
    raise exception 'El ticket está vacío';
  end if;

  for v_item in select * from jsonb_array_elements(p_items)
  loop
    v_quantity := (v_item ->> 'quantity')::integer;
    if v_quantity is null or v_quantity <= 0 then
      raise exception 'Cantidad inválida';
    end if;

    select * into v_product
    from public.products
    where id = (v_item ->> 'product_id')::uuid and business_id = v_biz
    for update;

    if not found then
      raise exception 'Hay un producto del ticket que ya no está en el catálogo';
    end if;
    if v_product.stock < v_quantity then
      raise exception 'No alcanza el stock de %', v_product.name;
    end if;

    update public.products set stock = stock - v_quantity where id = v_product.id;
    v_subtotal := v_subtotal + round(v_product.price * v_quantity, 2);
    v_items := v_items || jsonb_build_array(
      jsonb_build_object(
        'product_id', v_product.id,
        'barcode', v_product.barcode,
        'name', v_product.name,
        'unit_price', v_product.price,
        'quantity', v_quantity
      )
    );
  end loop;

  v_subtotal := round(v_subtotal, 2);
  v_has_amount := p_discount_amount is not null and p_discount_amount > 0;
  v_has_percent := p_discount_percent is not null and p_discount_percent > 0;

  if v_has_amount and v_has_percent then
    raise exception 'Usá descuento por porcentaje o por monto, no los dos';
  end if;

  if v_has_amount or v_has_percent then
    if not public.discounts_enabled() then
      raise exception 'Los descuentos están deshabilitados';
    end if;
    if v_has_percent then
      if p_discount_percent > 100 then
        raise exception 'El descuento no puede superar el 100%%';
      end if;
      v_discount_percent := round(p_discount_percent, 2);
      v_discount := round(v_subtotal * v_discount_percent / 100.0, 2);
    else
      v_discount := round(p_discount_amount, 2);
      if v_discount > v_subtotal then
        raise exception 'El descuento no puede ser mayor que el subtotal';
      end if;
      if v_subtotal > 0 then
        v_discount_percent := round((v_discount / v_subtotal) * 100.0, 2);
      else
        v_discount_percent := 0;
      end if;
    end if;
    if v_discount > v_subtotal then v_discount := v_subtotal; end if;
    if v_subtotal > 0 then
      v_effective_pct := round((v_discount / v_subtotal) * 100.0, 4);
    else
      v_effective_pct := 0;
    end if;
    v_max_pct := public.max_discount_percent();
    v_pin_above := public.require_pin_above_percent();
    if v_effective_pct > v_max_pct then
      raise exception 'El descuento supera el máximo permitido (%)%%', v_max_pct;
    end if;
    if v_effective_pct > v_pin_above then
      if public.current_staff_role() = 'admin' then
        v_authorized_by := v_staff_id;
      else
        if p_admin_pin is null or trim(p_admin_pin) = '' then
          raise exception 'Este descuento requiere PIN de administrador';
        end if;
        v_authorized_by := public.verify_admin_pin(p_admin_pin);
      end if;
    end if;
  else
    v_discount := 0;
    v_discount_percent := null;
  end if;

  v_total := round(v_subtotal - v_discount, 2);
  if v_total < 0 then v_total := 0; end if;

  if p_payment_method = 'efectivo' then
    if p_amount_received is null or p_amount_received < v_total then
      raise exception 'El monto recibido no alcanza';
    end if;
    v_change := round(p_amount_received - v_total, 2);
  else
    p_amount_received := null;
    v_change := null;
  end if;

  insert into public.sales (
    business_id, total, subtotal, discount_amount, discount_percent, discount_authorized_by,
    payment_method, amount_received, change_amount, shift_id, client_id
  )
  values (
    v_biz, v_total, v_subtotal, v_discount, v_discount_percent, v_authorized_by,
    p_payment_method, p_amount_received, v_change, v_shift_id, v_client_id
  )
  returning * into v_sale;

  insert into public.sale_items (sale_id, product_id, barcode, name, unit_price, quantity)
  select
    v_sale.id,
    (item ->> 'product_id')::uuid,
    item ->> 'barcode',
    item ->> 'name',
    (item ->> 'unit_price')::numeric,
    (item ->> 'quantity')::integer
  from jsonb_array_elements(v_items) as item;

  return jsonb_build_object(
    'id', v_sale.id,
    'number', v_sale.number,
    'created_at', v_sale.created_at,
    'total', v_sale.total,
    'subtotal', v_sale.subtotal,
    'discount_amount', v_sale.discount_amount,
    'discount_percent', v_sale.discount_percent,
    'discount_authorized_by', v_sale.discount_authorized_by,
    'payment_method', v_sale.payment_method,
    'amount_received', v_sale.amount_received,
    'change_amount', v_sale.change_amount,
    'shift_id', v_sale.shift_id,
    'client_id', v_sale.client_id,
    'items', v_items,
    'staff_id', v_staff_id,
    'replayed', false
  );
end;
$$;

revoke all on function public.cashier_permission(text) from public;
revoke all on function public.staff_allows(text) from public;
revoke all on function public.require_staff_allows(text) from public;
revoke all on function public.save_pos_settings(jsonb) from public;

grant execute on function public.cashier_permission(text) to anon, authenticated;
grant execute on function public.staff_allows(text) to anon, authenticated;
grant execute on function public.require_staff_allows(text) to anon, authenticated;
grant execute on function public.save_pos_settings(jsonb) to anon, authenticated;
grant execute on function public.void_sale(uuid, text) to anon, authenticated;
grant execute on function public.checkout_sale(jsonb, text, numeric, numeric, numeric, text, text) to anon, authenticated;

-- <<< END 014_cashier_permissions.sql

-- >>> BEGIN 015_business_recovery_email.sql
-- Email de recuperación editable desde Configuración (admin).
-- Pegá este archivo en Supabase → SQL Editor → Run (después de 014).

create or replace function public.get_business_recovery_email()
returns text
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_biz uuid;
  v_email text;
begin
  perform public.require_admin();
  v_biz := public.require_business();

  select email into v_email
  from public.businesses
  where id = v_biz;

  return v_email;
end;
$$;

create or replace function public.update_business_recovery_email(p_email text)
returns text
language plpgsql
security definer
set search_path = public
as $$
declare
  v_biz uuid;
  v_email text;
begin
  perform public.require_admin();
  v_biz := public.require_business();

  v_email := public.normalize_email(p_email);

  update public.businesses
  set email = v_email
  where id = v_biz;

  -- Mismo email en admins activos del negocio (recuperación de PIN).
  update public.staff
  set
    email = v_email,
    updated_at = now()
  where business_id = v_biz
    and role = 'admin'
    and active;

  return v_email;
end;
$$;

revoke all on function public.get_business_recovery_email() from public;
revoke all on function public.update_business_recovery_email(text) from public;

grant execute on function public.get_business_recovery_email() to anon, authenticated;
grant execute on function public.update_business_recovery_email(text) to anon, authenticated;

-- <<< END 015_business_recovery_email.sql

-- >>> BEGIN 016_change_own_pin.sql
-- Cualquier usuario logueado puede cambiar su propio PIN (pide el actual).
-- Pegá este archivo en Supabase → SQL Editor → Run (después de 015).

create or replace function public.change_own_pin(p_current_pin text, p_new_pin text)
returns void
language plpgsql
security definer
set search_path = public, extensions
as $$
declare
  v_staff_id uuid;
  v_staff public.staff;
  v_token uuid := public.staff_session_token();
begin
  v_staff_id := public.require_staff();
  perform public.validate_staff_pin(p_current_pin);
  perform public.validate_staff_pin(p_new_pin);

  if p_current_pin = p_new_pin then
    raise exception 'El PIN nuevo tiene que ser distinto al actual';
  end if;

  select * into v_staff
  from public.staff
  where id = v_staff_id and active
  for update;

  if v_staff.id is null then
    raise exception 'Usuario no encontrado';
  end if;

  if v_staff.pin_hash is distinct from extensions.crypt(p_current_pin, v_staff.pin_hash) then
    raise exception 'PIN actual incorrecto';
  end if;

  update public.staff
  set
    pin_hash = public.hash_staff_pin(p_new_pin),
    updated_at = now()
  where id = v_staff.id;

  -- Cierra otras sesiones; deja la actual.
  if v_token is not null then
    delete from public.staff_sessions
    where staff_id = v_staff.id
      and token is distinct from v_token;
  else
    delete from public.staff_sessions where staff_id = v_staff.id;
  end if;
end;
$$;

revoke all on function public.change_own_pin(text, text) from public;
grant execute on function public.change_own_pin(text, text) to anon, authenticated;

-- <<< END 016_change_own_pin.sql

-- >>> BEGIN 017_audit_events.sql
-- Auditoría simple: anular venta, stock, inventario, cambio/reset de PIN.
-- Pegá este archivo en Supabase → SQL Editor → Run (después de 016).

create table if not exists public.audit_events (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses (id) on delete cascade,
  staff_id uuid references public.staff (id) on delete set null,
  staff_name text not null default '',
  action text not null,
  summary text not null,
  details jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  constraint audit_events_action_check check (
    action in ('void_sale', 'stock_adjust', 'inventory_apply', 'pin_change', 'pin_reset')
  )
);

create index if not exists audit_events_business_created_idx
  on public.audit_events (business_id, created_at desc);

alter table public.audit_events enable row level security;

grant select on table public.audit_events to anon, authenticated;

drop policy if exists audit_events_select on public.audit_events;
create policy audit_events_select on public.audit_events
  for select
  using (
    public.current_staff_id() is not null
    and business_id = public.current_business_id()
    and public.current_staff_role() = 'admin'
  );

-- Solo vía security definer (sin policies de insert/update/delete).

create or replace function public.log_audit_event(
  p_action text,
  p_summary text,
  p_details jsonb default '{}'::jsonb
)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_staff_id uuid;
  v_biz uuid;
  v_name text;
begin
  if p_action is null or p_action not in (
    'void_sale', 'stock_adjust', 'inventory_apply', 'pin_change', 'pin_reset'
  ) then
    raise exception 'Acción de auditoría inválida';
  end if;

  v_staff_id := public.current_staff_id();
  v_biz := public.current_business_id();
  if v_biz is null then
    raise exception 'Tenés que iniciar sesión';
  end if;

  if v_staff_id is not null then
    select name into v_name from public.staff where id = v_staff_id;
  end if;

  insert into public.audit_events (
    business_id, staff_id, staff_name, action, summary, details
  )
  values (
    v_biz,
    v_staff_id,
    coalesce(v_name, ''),
    p_action,
    coalesce(nullif(trim(p_summary), ''), p_action),
    coalesce(p_details, '{}'::jsonb)
  );
end;
$$;

-- Variante sin sesión (p. ej. reset de PIN por email desde service_role).
create or replace function public.log_audit_event_for(
  p_business_id uuid,
  p_staff_id uuid,
  p_staff_name text,
  p_action text,
  p_summary text,
  p_details jsonb default '{}'::jsonb
)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if p_business_id is null then
    raise exception 'Negocio requerido para auditoría';
  end if;
  if p_action is null or p_action not in (
    'void_sale', 'stock_adjust', 'inventory_apply', 'pin_change', 'pin_reset'
  ) then
    raise exception 'Acción de auditoría inválida';
  end if;

  insert into public.audit_events (
    business_id, staff_id, staff_name, action, summary, details
  )
  values (
    p_business_id,
    p_staff_id,
    coalesce(nullif(trim(p_staff_name), ''), ''),
    p_action,
    coalesce(nullif(trim(p_summary), ''), p_action),
    coalesce(p_details, '{}'::jsonb)
  );
end;
$$;

create or replace function public.list_audit_events(p_limit integer default 100)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_biz uuid;
  v_limit integer;
begin
  perform public.require_admin();
  v_biz := public.require_business();
  v_limit := greatest(1, least(coalesce(p_limit, 100), 500));

  return coalesce(
    (
      select jsonb_agg(to_jsonb(t) order by t.created_at desc)
      from (
        select
          e.id,
          e.staff_id,
          e.staff_name,
          e.action,
          e.summary,
          e.details,
          e.created_at
        from public.audit_events e
        where e.business_id = v_biz
        order by e.created_at desc
        limit v_limit
      ) t
    ),
    '[]'::jsonb
  );
end;
$$;

-- void_sale: log al final
create or replace function public.void_sale(p_sale_id uuid, p_reason text)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_staff uuid;
  v_biz uuid;
  v_sale public.sales%rowtype;
  v_reason text;
  v_item record;
begin
  v_staff := public.require_staff_allows('anularVentas');
  v_biz := public.require_business();
  v_reason := trim(coalesce(p_reason, ''));

  if length(v_reason) < 3 then
    raise exception 'Ingresá un motivo de al menos 3 caracteres';
  end if;
  if length(v_reason) > 200 then
    raise exception 'El motivo es demasiado largo';
  end if;

  select * into v_sale
  from public.sales
  where id = p_sale_id
    and business_id = v_biz
  for update;

  if v_sale.id is null then
    raise exception 'No se encontró el ticket';
  end if;

  if v_sale.status = 'voided' then
    raise exception 'Ese ticket ya está anulado';
  end if;

  for v_item in
    select product_id, quantity
    from public.sale_items
    where sale_id = v_sale.id
      and product_id is not null
  loop
    update public.products
    set stock = stock + v_item.quantity
    where id = v_item.product_id
      and business_id = v_biz;
  end loop;

  update public.sales
  set
    status = 'voided',
    voided_at = now(),
    voided_by = v_staff,
    void_reason = v_reason
  where id = v_sale.id
  returning * into v_sale;

  perform public.log_audit_event(
    'void_sale',
    format('Anuló venta #%s', v_sale.number),
    jsonb_build_object(
      'sale_id', v_sale.id,
      'sale_number', v_sale.number,
      'reason', v_reason,
      'total', v_sale.total
    )
  );

  return jsonb_build_object(
    'id', v_sale.id,
    'number', v_sale.number,
    'status', v_sale.status,
    'voided_at', v_sale.voided_at,
    'void_reason', v_sale.void_reason,
    'voided_by', v_staff
  );
end;
$$;

-- adjust_stock: log al final
create or replace function public.adjust_stock(
  p_product_id uuid,
  p_kind text,
  p_quantity integer,
  p_reason text default null
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_admin uuid;
  v_biz uuid;
  v_admin_name text;
  v_product public.products%rowtype;
  v_kind public.stock_movement_kind;
  v_reason text;
  v_before integer;
  v_after integer;
  v_row public.stock_movements%rowtype;
begin
  v_admin := public.require_staff_allows('stock');
  v_biz := public.require_business();

  select name into v_admin_name from public.staff where id = v_admin;

  if p_kind is null or p_kind not in ('entrada', 'merma') then
    raise exception 'El tipo de ajuste tiene que ser entrada o merma';
  end if;
  v_kind := p_kind::public.stock_movement_kind;

  if p_quantity is null or p_quantity <= 0 then
    raise exception 'La cantidad tiene que ser un entero mayor a 0';
  end if;
  if p_quantity > 999999 then
    raise exception 'La cantidad es demasiado grande';
  end if;

  v_reason := nullif(trim(coalesce(p_reason, '')), '');
  if v_kind = 'merma' then
    if v_reason is null or length(v_reason) < 3 then
      raise exception 'Ingresá un motivo de al menos 3 caracteres';
    end if;
  end if;
  if v_reason is not null and length(v_reason) > 200 then
    raise exception 'El motivo es demasiado largo';
  end if;

  select * into v_product
  from public.products
  where id = p_product_id and business_id = v_biz
  for update;

  if v_product.id is null then
    raise exception 'No se encontró el producto';
  end if;

  v_before := v_product.stock;
  if v_kind = 'entrada' then
    v_after := v_before + p_quantity;
  else
    if v_before < p_quantity then
      raise exception 'No alcanza el stock de % (hay %)', v_product.name, v_before;
    end if;
    v_after := v_before - p_quantity;
  end if;

  update public.products set stock = v_after where id = v_product.id;

  insert into public.stock_movements (
    business_id, product_id, product_name, product_barcode, kind, quantity,
    stock_before, stock_after, reason, source, created_by
  )
  values (
    v_biz, v_product.id, v_product.name, v_product.barcode, v_kind, p_quantity,
    v_before, v_after, v_reason, 'ajuste', v_admin
  )
  returning * into v_row;

  perform public.log_audit_event(
    'stock_adjust',
    format(
      'Ajuste de stock · %s · %s %s',
      v_product.name,
      case when v_kind = 'entrada' then '+' else '-' end,
      p_quantity
    ),
    jsonb_build_object(
      'product_id', v_product.id,
      'product_name', v_product.name,
      'product_barcode', v_product.barcode,
      'kind', v_kind,
      'quantity', p_quantity,
      'stock_before', v_before,
      'stock_after', v_after,
      'reason', v_reason,
      'movement_id', v_row.id
    )
  );

  return jsonb_build_object(
    'id', v_row.id,
    'product_id', v_row.product_id,
    'product_name', v_row.product_name,
    'product_barcode', v_row.product_barcode,
    'kind', v_row.kind,
    'quantity', v_row.quantity,
    'stock_before', v_row.stock_before,
    'stock_after', v_row.stock_after,
    'reason', v_row.reason,
    'source', v_row.source,
    'created_at', v_row.created_at,
    'created_by', jsonb_build_object('id', v_admin, 'name', coalesce(v_admin_name, ''))
  );
end;
$$;

-- apply_inventory_count: un evento con conteo/ajustados
create or replace function public.apply_inventory_count(p_counts jsonb, p_reason text)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_admin uuid;
  v_biz uuid;
  v_admin_name text;
  v_reason text;
  v_item jsonb;
  v_product public.products%rowtype;
  v_counted integer;
  v_before integer;
  v_after integer;
  v_delta integer;
  v_kind public.stock_movement_kind;
  v_row public.stock_movements%rowtype;
  v_movements jsonb := '[]'::jsonb;
  v_counted_n integer := 0;
  v_adjusted_n integer := 0;
  v_unchanged_n integer := 0;
begin
  v_admin := public.require_staff_allows('inventario');
  v_biz := public.require_business();
  select name into v_admin_name from public.staff where id = v_admin;

  v_reason := trim(coalesce(p_reason, ''));
  if length(v_reason) < 3 then
    raise exception 'Ingresá un motivo de al menos 3 caracteres';
  end if;
  if length(v_reason) > 200 then
    raise exception 'El motivo es demasiado largo';
  end if;
  if p_counts is null or jsonb_typeof(p_counts) <> 'array' or jsonb_array_length(p_counts) = 0 then
    raise exception 'No hay productos contados para aplicar';
  end if;

  for v_item in select * from jsonb_array_elements(p_counts)
  loop
    v_counted_n := v_counted_n + 1;
    v_counted := (v_item ->> 'counted')::integer;
    if v_counted is null or v_counted < 0 then
      raise exception 'El conteo tiene que ser un entero de 0 para arriba';
    end if;
    if v_counted > 999999 then
      raise exception 'El conteo es demasiado grande';
    end if;

    select * into v_product
    from public.products
    where id = (v_item ->> 'product_id')::uuid and business_id = v_biz
    for update;

    if not found then
      raise exception 'Hay un producto del conteo que ya no está en el catálogo';
    end if;

    v_before := v_product.stock;
    v_after := v_counted;
    if v_after = v_before then
      v_unchanged_n := v_unchanged_n + 1;
      continue;
    end if;

    v_delta := abs(v_after - v_before);
    if v_after > v_before then v_kind := 'entrada'; else v_kind := 'merma'; end if;

    update public.products set stock = v_after where id = v_product.id;

    insert into public.stock_movements (
      business_id, product_id, product_name, product_barcode, kind, quantity,
      stock_before, stock_after, reason, source, created_by
    )
    values (
      v_biz, v_product.id, v_product.name, v_product.barcode, v_kind, v_delta,
      v_before, v_after, v_reason, 'inventario', v_admin
    )
    returning * into v_row;

    v_adjusted_n := v_adjusted_n + 1;
    v_movements := v_movements || jsonb_build_array(
      jsonb_build_object(
        'id', v_row.id,
        'product_id', v_row.product_id,
        'product_name', v_row.product_name,
        'product_barcode', v_row.product_barcode,
        'kind', v_row.kind,
        'quantity', v_row.quantity,
        'stock_before', v_row.stock_before,
        'stock_after', v_row.stock_after,
        'reason', v_row.reason,
        'source', v_row.source,
        'created_at', v_row.created_at,
        'created_by', jsonb_build_object('id', v_admin, 'name', coalesce(v_admin_name, ''))
      )
    );
  end loop;

  perform public.log_audit_event(
    'inventory_apply',
    format(
      'Inventario · %s contados · %s ajustados',
      v_counted_n,
      v_adjusted_n
    ),
    jsonb_build_object(
      'counted', v_counted_n,
      'adjusted', v_adjusted_n,
      'unchanged', v_unchanged_n,
      'reason', v_reason
    )
  );

  return jsonb_build_object(
    'counted', v_counted_n,
    'adjusted', v_adjusted_n,
    'unchanged', v_unchanged_n,
    'reason', v_reason,
    'movements', v_movements
  );
end;
$$;

-- change_own_pin: log al final
create or replace function public.change_own_pin(p_current_pin text, p_new_pin text)
returns void
language plpgsql
security definer
set search_path = public, extensions
as $$
declare
  v_staff_id uuid;
  v_staff public.staff;
  v_token uuid := public.staff_session_token();
begin
  v_staff_id := public.require_staff();
  perform public.validate_staff_pin(p_current_pin);
  perform public.validate_staff_pin(p_new_pin);

  if p_current_pin = p_new_pin then
    raise exception 'El PIN nuevo tiene que ser distinto al actual';
  end if;

  select * into v_staff
  from public.staff
  where id = v_staff_id and active
  for update;

  if v_staff.id is null then
    raise exception 'Usuario no encontrado';
  end if;

  if v_staff.pin_hash is distinct from extensions.crypt(p_current_pin, v_staff.pin_hash) then
    raise exception 'PIN actual incorrecto';
  end if;

  update public.staff
  set
    pin_hash = public.hash_staff_pin(p_new_pin),
    updated_at = now()
  where id = v_staff.id;

  if v_token is not null then
    delete from public.staff_sessions
    where staff_id = v_staff.id
      and token is distinct from v_token;
  else
    delete from public.staff_sessions where staff_id = v_staff.id;
  end if;

  perform public.log_audit_event(
    'pin_change',
    'Cambió su PIN',
    jsonb_build_object('staff_id', v_staff.id)
  );
end;
$$;

-- prepare_staff_pin_reset: log pin_reset (staff cuyo PIN se reseteó)
create or replace function public.prepare_staff_pin_reset(
  p_business_code text,
  p_staff_id uuid
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_code text;
  v_business public.businesses;
  v_staff public.staff;
  v_email text;
  v_pin text;
  v_digits text := '0123456789';
  v_i integer;
begin
  v_code := public.normalize_business_code(p_business_code);
  if v_code is null or length(v_code) < 3 then
    raise exception 'Código de negocio inválido';
  end if;

  if p_staff_id is null then
    raise exception 'Usuario no encontrado';
  end if;

  select * into v_business
  from public.businesses
  where code = v_code;

  if v_business.id is null then
    raise exception 'No encontramos un negocio con ese código';
  end if;

  select * into v_staff
  from public.staff
  where id = p_staff_id
    and business_id = v_business.id
    and active;

  if v_staff.id is null then
    raise exception 'Usuario no encontrado';
  end if;

  if v_staff.role is distinct from 'admin' then
    raise exception 'Solo se puede recuperar el PIN de un administrador';
  end if;

  v_email := coalesce(nullif(trim(v_staff.email), ''), nullif(trim(v_business.email), ''));
  if v_email is null or v_email = '' then
    raise exception 'Este negocio no tiene email de recuperación';
  end if;
  v_email := lower(v_email);

  if v_staff.pin_reset_at is not null and v_staff.pin_reset_at > now() - interval '2 minutes' then
    raise exception 'Ya pediste un PIN hace poco. Esperá un momento e intentá de nuevo';
  end if;

  v_pin := '';
  for v_i in 1..6 loop
    v_pin := v_pin || substr(v_digits, 1 + floor(random() * 10)::integer, 1);
  end loop;

  update public.staff
  set
    pin_hash = public.hash_staff_pin(v_pin),
    pin_reset_at = now(),
    email = coalesce(email, v_email),
    updated_at = now()
  where id = v_staff.id;

  update public.businesses
  set email = coalesce(email, v_email)
  where id = v_business.id;

  delete from public.staff_sessions where staff_id = v_staff.id;

  perform public.log_audit_event_for(
    v_business.id,
    v_staff.id,
    v_staff.name,
    'pin_reset',
    'Reset de PIN por email',
    jsonb_build_object(
      'staff_id', v_staff.id,
      'email', v_email
    )
  );

  return jsonb_build_object(
    'email', v_email,
    'business_name', v_business.name,
    'business_code', v_business.code,
    'staff_name', v_staff.name,
    'pin', v_pin
  );
end;
$$;

revoke all on function public.log_audit_event(text, text, jsonb) from public;
revoke all on function public.log_audit_event_for(uuid, uuid, text, text, text, jsonb) from public;
revoke all on function public.list_audit_events(integer) from public;
revoke all on function public.void_sale(uuid, text) from public;
revoke all on function public.adjust_stock(uuid, text, integer, text) from public;
revoke all on function public.apply_inventory_count(jsonb, text) from public;
revoke all on function public.change_own_pin(text, text) from public;
revoke all on function public.prepare_staff_pin_reset(text, uuid) from public;

grant execute on function public.list_audit_events(integer) to anon, authenticated;
grant execute on function public.void_sale(uuid, text) to anon, authenticated;
grant execute on function public.adjust_stock(uuid, text, integer, text) to anon, authenticated;
grant execute on function public.apply_inventory_count(jsonb, text) to anon, authenticated;
grant execute on function public.change_own_pin(text, text) to anon, authenticated;
grant execute on function public.prepare_staff_pin_reset(text, uuid) to service_role;

-- Helpers solo internos (security definer callers); sin grant a anon/authenticated.
grant execute on function public.log_audit_event(text, text, jsonb) to postgres, service_role;
grant execute on function public.log_audit_event_for(uuid, uuid, text, text, text, jsonb) to postgres, service_role;

-- <<< END 017_audit_events.sql

-- >>> BEGIN 018_alphanumeric_password.sql
-- Contraseña alfanumérica (4–32, sin espacios). Pegá en SQL Editor después de 017.

create or replace function public.validate_staff_pin(p_pin text)
returns void
language plpgsql
immutable
as $$
begin
  if p_pin is null
    or char_length(p_pin) < 4
    or char_length(p_pin) > 32
    or p_pin ~ '\s'
  then
    raise exception 'La contraseña tiene que tener entre 4 y 32 caracteres, sin espacios';
  end if;
end;
$$;

-- Reset por email: clave temporal alfanumérica de 8 caracteres.
create or replace function public.prepare_staff_pin_reset(
  p_business_code text,
  p_staff_id uuid
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_code text;
  v_business public.businesses;
  v_staff public.staff;
  v_email text;
  v_pin text;
  v_alphabet text := 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789';
  v_i integer;
begin
  v_code := public.normalize_business_code(p_business_code);
  if v_code is null or length(v_code) < 3 then
    raise exception 'Código de negocio inválido';
  end if;

  if p_staff_id is null then
    raise exception 'Usuario no encontrado';
  end if;

  select * into v_business
  from public.businesses
  where code = v_code;

  if v_business.id is null then
    raise exception 'No encontramos un negocio con ese código';
  end if;

  select * into v_staff
  from public.staff
  where id = p_staff_id
    and business_id = v_business.id
    and active;

  if v_staff.id is null then
    raise exception 'Usuario no encontrado';
  end if;

  if v_staff.role is distinct from 'admin' then
    raise exception 'Solo se puede recuperar la contraseña de un administrador';
  end if;

  v_email := coalesce(nullif(trim(v_staff.email), ''), nullif(trim(v_business.email), ''));
  if v_email is null or v_email = '' then
    raise exception 'Este negocio no tiene email de recuperación';
  end if;
  v_email := lower(v_email);

  if v_staff.pin_reset_at is not null and v_staff.pin_reset_at > now() - interval '2 minutes' then
    raise exception 'Ya pediste una contraseña hace poco. Esperá un momento e intentá de nuevo';
  end if;

  v_pin := '';
  for v_i in 1..8 loop
    v_pin := v_pin || substr(v_alphabet, 1 + floor(random() * length(v_alphabet))::integer, 1);
  end loop;

  update public.staff
  set
    pin_hash = public.hash_staff_pin(v_pin),
    pin_reset_at = now(),
    email = coalesce(email, v_email),
    updated_at = now()
  where id = v_staff.id;

  update public.businesses
  set email = coalesce(email, v_email)
  where id = v_business.id;

  delete from public.staff_sessions where staff_id = v_staff.id;

  perform public.log_audit_event_for(
    v_business.id,
    v_staff.id,
    v_staff.name,
    'pin_reset',
    'Reset de contraseña por email',
    jsonb_build_object(
      'staff_id', v_staff.id,
      'email', v_email
    )
  );

  return jsonb_build_object(
    'email', v_email,
    'business_name', v_business.name,
    'business_code', v_business.code,
    'staff_name', v_staff.name,
    'pin', v_pin
  );
end;
$$;

-- change_own_pin: mensajes y auditoría con “contraseña”
create or replace function public.change_own_pin(p_current_pin text, p_new_pin text)
returns void
language plpgsql
security definer
set search_path = public, extensions
as $$
declare
  v_staff_id uuid;
  v_staff public.staff;
  v_token uuid := public.staff_session_token();
begin
  v_staff_id := public.require_staff();
  perform public.validate_staff_pin(p_current_pin);
  perform public.validate_staff_pin(p_new_pin);

  if p_current_pin = p_new_pin then
    raise exception 'La contraseña nueva tiene que ser distinta a la actual';
  end if;

  select * into v_staff
  from public.staff
  where id = v_staff_id and active
  for update;

  if v_staff.id is null then
    raise exception 'Usuario no encontrado';
  end if;

  if v_staff.pin_hash is distinct from extensions.crypt(p_current_pin, v_staff.pin_hash) then
    raise exception 'Contraseña actual incorrecta';
  end if;

  update public.staff
  set
    pin_hash = public.hash_staff_pin(p_new_pin),
    updated_at = now()
  where id = v_staff.id;

  if v_token is not null then
    delete from public.staff_sessions
    where staff_id = v_staff.id
      and token is distinct from v_token;
  else
    delete from public.staff_sessions where staff_id = v_staff.id;
  end if;

  perform public.log_audit_event(
    'pin_change',
    'Cambió su contraseña',
    jsonb_build_object('staff_id', v_staff.id)
  );
end;
$$;

revoke all on function public.prepare_staff_pin_reset(text, uuid) from public;
revoke all on function public.prepare_staff_pin_reset(text, uuid) from anon, authenticated;
grant execute on function public.prepare_staff_pin_reset(text, uuid) to service_role;

revoke all on function public.change_own_pin(text, text) from public;
grant execute on function public.change_own_pin(text, text) to anon, authenticated;

-- <<< END 018_alphanumeric_password.sql

-- >>> BEGIN 019_billing_entitlements.sql
-- Monetización v1: trial 14 días → Free limitado o Pro.
-- Pegá este archivo en Supabase → SQL Editor → Run (después de 018).

alter table public.businesses
  add column if not exists plan text,
  add column if not exists trial_ends_at timestamptz,
  add column if not exists plan_updated_at timestamptz;

update public.businesses
set plan = coalesce(plan, 'free')
where plan is null;

alter table public.businesses
  alter column plan set default 'free',
  alter column plan set not null;

do $$
begin
  if not exists (
    select 1 from pg_constraint where conname = 'businesses_plan_check'
  ) then
    alter table public.businesses
      add constraint businesses_plan_check check (plan in ('free', 'pro'));
  end if;
end $$;

-- DEMO siempre Pro.
update public.businesses
set
  plan = 'pro',
  trial_ends_at = null,
  plan_updated_at = coalesce(plan_updated_at, now())
where code = 'DEMO';

-- Negocios ya existentes (no DEMO): una ventana de trial de 14 días al activar billing.
update public.businesses
set
  trial_ends_at = now() + interval '14 days',
  plan_updated_at = coalesce(plan_updated_at, now())
where code is distinct from 'DEMO'
  and trial_ends_at is null
  and plan is distinct from 'pro';

create or replace function public.business_plan_status(p_business_id uuid)
returns text
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_plan text;
  v_trial timestamptz;
  v_code text;
begin
  if p_business_id is null then
    return 'free';
  end if;

  select plan, trial_ends_at, code
  into v_plan, v_trial, v_code
  from public.businesses
  where id = p_business_id;

  if v_code is null then
    return 'free';
  end if;

  if v_code = 'DEMO' or v_plan = 'pro' then
    return 'pro';
  end if;

  if v_trial is not null and v_trial > now() then
    return 'trial';
  end if;

  return 'free';
end;
$$;

create or replace function public.business_has_pro_access(p_business_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select public.business_plan_status(p_business_id) in ('pro', 'trial');
$$;

create or replace function public.build_business_entitlements(p_business_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_status text;
  v_trial timestamptz;
  v_pro boolean;
begin
  v_status := public.business_plan_status(p_business_id);
  select trial_ends_at into v_trial from public.businesses where id = p_business_id;
  v_pro := v_status in ('pro', 'trial');

  return jsonb_build_object(
    'status', v_status,
    'trial_ends_at', v_trial,
    'staff_limit', case when v_pro then null else 2 end,
    'features', jsonb_build_object(
      'inventory', v_pro,
      'audit', v_pro,
      'export', v_pro,
      'unlimited_staff', v_pro
    )
  );
end;
$$;

create or replace function public.get_business_entitlements()
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
begin
  return public.build_business_entitlements(public.require_business());
end;
$$;

create or replace function public.require_pro_feature(p_feature text)
returns void
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_biz uuid;
  v_status text;
begin
  v_biz := public.require_business();
  if public.business_has_pro_access(v_biz) then
    return;
  end if;

  v_status := public.business_plan_status(v_biz);
  if p_feature = 'inventory' then
    raise exception 'El inventario físico es del plan Pro. Tu plan actual es %.', v_status;
  elsif p_feature = 'audit' then
    raise exception 'La auditoría es del plan Pro. Tu plan actual es %.', v_status;
  elsif p_feature = 'unlimited_staff' then
    raise exception 'En el plan Free podés tener hasta 2 usuarios activos. Pasá a Pro para agregar más.';
  elsif p_feature = 'export' then
    raise exception 'Los exportes son del plan Pro. Tu plan actual es %.', v_status;
  else
    raise exception 'Esa función es del plan Pro. Tu plan actual es %.', v_status;
  end if;
end;
$$;

-- Incluye entitlements en cada sesión.
create or replace function public.staff_session_payload(
  p_token uuid,
  p_expires timestamptz,
  p_staff public.staff
)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_business public.businesses;
begin
  select * into v_business from public.businesses where id = p_staff.business_id;
  return jsonb_build_object(
    'token', p_token,
    'expires_at', p_expires,
    'staff', jsonb_build_object(
      'id', p_staff.id,
      'name', p_staff.name,
      'role', p_staff.role
    ),
    'business', case
      when v_business.id is null then null
      else public.business_payload(v_business)
    end,
    'entitlements', public.build_business_entitlements(p_staff.business_id)
  );
end;
$$;

-- create_business: trial 14 días
create or replace function public.create_business(
  p_code text,
  p_name text,
  p_admin_name text,
  p_pin text,
  p_email text default null
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_code text;
  v_biz_name text;
  v_admin_name text;
  v_email text;
  v_business public.businesses;
  v_staff public.staff;
  v_token uuid;
  v_expires timestamptz := now() + interval '12 hours';
begin
  v_code := public.normalize_business_code(p_code);
  if v_code is null or length(v_code) < 3 or length(v_code) > 16 then
    raise exception 'El código del negocio tiene que tener entre 3 y 16 letras o números';
  end if;

  v_biz_name := trim(coalesce(p_name, ''));
  if v_biz_name = '' or length(v_biz_name) > 80 then
    raise exception 'Ingresá un nombre de negocio válido';
  end if;

  v_admin_name := trim(coalesce(p_admin_name, ''));
  if v_admin_name = '' or length(v_admin_name) > 60 then
    raise exception 'Ingresá un nombre válido';
  end if;

  v_email := public.normalize_email(p_email);
  perform public.validate_staff_pin(p_pin);

  if exists (select 1 from public.businesses where code = v_code) then
    raise exception 'Ya existe un negocio con ese código';
  end if;

  insert into public.businesses (code, name, email, plan, trial_ends_at, plan_updated_at)
  values (
    v_code,
    v_biz_name,
    v_email,
    'free',
    now() + interval '14 days',
    now()
  )
  returning * into v_business;

  insert into public.pos_settings (business_id, data)
  values (v_business.id, public.default_pos_settings_data(v_biz_name));

  insert into public.staff (business_id, name, role, pin_hash, active, email)
  values (v_business.id, v_admin_name, 'admin', public.hash_staff_pin(p_pin), true, v_email)
  returning * into v_staff;

  insert into public.staff_sessions (staff_id, expires_at)
  values (v_staff.id, v_expires)
  returning token into v_token;

  return public.staff_session_payload(v_token, v_expires, v_staff);
end;
$$;

-- staff_upsert: límite de 2 activos en Free
create or replace function public.staff_upsert(
  p_id uuid,
  p_name text,
  p_role text,
  p_pin text,
  p_active boolean
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_name text;
  v_role public.staff_role;
  v_staff public.staff;
  v_admin_count integer;
  v_biz uuid;
  v_active boolean;
  v_active_count integer;
  v_was_active boolean;
begin
  perform public.require_admin();
  v_biz := public.require_business();
  v_name := trim(p_name);
  if v_name = '' or length(v_name) > 60 then
    raise exception 'Ingresá un nombre válido';
  end if;

  if p_role not in ('admin', 'cajero') then
    raise exception 'Rol inválido';
  end if;
  v_role := p_role::public.staff_role;
  v_active := coalesce(p_active, true);

  if p_id is null then
    if p_pin is null then
      raise exception 'Ingresá una contraseña para el usuario nuevo';
    end if;
    perform public.validate_staff_pin(p_pin);

    if v_active and not public.business_has_pro_access(v_biz) then
      select count(*) into v_active_count
      from public.staff
      where business_id = v_biz and active;
      if v_active_count >= 2 then
        perform public.require_pro_feature('unlimited_staff');
      end if;
    end if;

    insert into public.staff (business_id, name, role, pin_hash, active)
    values (v_biz, v_name, v_role, public.hash_staff_pin(p_pin), v_active)
    returning * into v_staff;
  else
    select * into v_staff
    from public.staff
    where id = p_id and business_id = v_biz;
    if v_staff.id is null then
      raise exception 'Usuario no encontrado';
    end if;

    v_was_active := v_staff.active;

    if v_staff.role = 'admin' and (v_role = 'cajero' or v_active = false) then
      select count(*) into v_admin_count
      from public.staff
      where role = 'admin' and active and id <> p_id and business_id = v_biz;
      if v_admin_count = 0 then
        raise exception 'Tiene que quedar al menos un administrador activo';
      end if;
    end if;

    if v_active and not v_was_active and not public.business_has_pro_access(v_biz) then
      select count(*) into v_active_count
      from public.staff
      where business_id = v_biz and active and id <> p_id;
      if v_active_count >= 2 then
        perform public.require_pro_feature('unlimited_staff');
      end if;
    end if;

    if p_pin is not null and length(trim(p_pin)) > 0 then
      perform public.validate_staff_pin(p_pin);
      update public.staff
      set
        name = v_name,
        role = v_role,
        active = v_active,
        pin_hash = public.hash_staff_pin(p_pin),
        updated_at = now()
      where id = p_id and business_id = v_biz
      returning * into v_staff;
    else
      update public.staff
      set
        name = v_name,
        role = v_role,
        active = v_active,
        updated_at = now()
      where id = p_id and business_id = v_biz
      returning * into v_staff;
    end if;

    if v_active = false then
      delete from public.staff_sessions where staff_id = p_id;
    end if;
  end if;

  return jsonb_build_object(
    'id', v_staff.id,
    'name', v_staff.name,
    'role', v_staff.role,
    'active', v_staff.active,
    'created_at', v_staff.created_at
  );
end;
$$;

-- list_audit_events: Pro
create or replace function public.list_audit_events(p_limit integer default 100)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_biz uuid;
  v_limit integer;
begin
  perform public.require_admin();
  perform public.require_pro_feature('audit');
  v_biz := public.require_business();
  v_limit := greatest(1, least(coalesce(p_limit, 100), 500));

  return coalesce(
    (
      select jsonb_agg(to_jsonb(t) order by t.created_at desc)
      from (
        select
          e.id,
          e.staff_id,
          e.staff_name,
          e.action,
          e.summary,
          e.details,
          e.created_at
        from public.audit_events e
        where e.business_id = v_biz
        order by e.created_at desc
        limit v_limit
      ) t
    ),
    '[]'::jsonb
  );
end;
$$;

-- apply_inventory_count: Pro (cuerpo = 017 + gate)
create or replace function public.apply_inventory_count(p_counts jsonb, p_reason text)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_admin uuid;
  v_biz uuid;
  v_admin_name text;
  v_reason text;
  v_item jsonb;
  v_product public.products%rowtype;
  v_counted integer;
  v_before integer;
  v_after integer;
  v_delta integer;
  v_kind public.stock_movement_kind;
  v_row public.stock_movements%rowtype;
  v_movements jsonb := '[]'::jsonb;
  v_counted_n integer := 0;
  v_adjusted_n integer := 0;
  v_unchanged_n integer := 0;
begin
  v_admin := public.require_staff_allows('inventario');
  perform public.require_pro_feature('inventory');
  v_biz := public.require_business();
  select name into v_admin_name from public.staff where id = v_admin;

  v_reason := trim(coalesce(p_reason, ''));
  if length(v_reason) < 3 then
    raise exception 'Ingresá un motivo de al menos 3 caracteres';
  end if;
  if length(v_reason) > 200 then
    raise exception 'El motivo es demasiado largo';
  end if;
  if p_counts is null or jsonb_typeof(p_counts) <> 'array' or jsonb_array_length(p_counts) = 0 then
    raise exception 'No hay productos contados para aplicar';
  end if;

  for v_item in select * from jsonb_array_elements(p_counts)
  loop
    v_counted_n := v_counted_n + 1;
    v_counted := (v_item ->> 'counted')::integer;
    if v_counted is null or v_counted < 0 then
      raise exception 'El conteo tiene que ser un entero de 0 para arriba';
    end if;
    if v_counted > 999999 then
      raise exception 'El conteo es demasiado grande';
    end if;

    select * into v_product
    from public.products
    where id = (v_item ->> 'product_id')::uuid and business_id = v_biz
    for update;

    if not found then
      raise exception 'Hay un producto del conteo que ya no está en el catálogo';
    end if;

    v_before := v_product.stock;
    v_after := v_counted;
    if v_after = v_before then
      v_unchanged_n := v_unchanged_n + 1;
      continue;
    end if;

    v_delta := abs(v_after - v_before);
    if v_after > v_before then v_kind := 'entrada'; else v_kind := 'merma'; end if;

    update public.products set stock = v_after where id = v_product.id;

    insert into public.stock_movements (
      business_id, product_id, product_name, product_barcode, kind, quantity,
      stock_before, stock_after, reason, source, created_by
    )
    values (
      v_biz, v_product.id, v_product.name, v_product.barcode, v_kind, v_delta,
      v_before, v_after, v_reason, 'inventario', v_admin
    )
    returning * into v_row;

    v_adjusted_n := v_adjusted_n + 1;
    v_movements := v_movements || jsonb_build_array(
      jsonb_build_object(
        'id', v_row.id,
        'product_id', v_row.product_id,
        'product_name', v_row.product_name,
        'product_barcode', v_row.product_barcode,
        'kind', v_row.kind,
        'quantity', v_row.quantity,
        'stock_before', v_row.stock_before,
        'stock_after', v_row.stock_after,
        'reason', v_row.reason,
        'source', v_row.source,
        'created_at', v_row.created_at,
        'created_by', jsonb_build_object('id', v_admin, 'name', coalesce(v_admin_name, ''))
      )
    );
  end loop;

  perform public.log_audit_event(
    'inventory_apply',
    format(
      'Inventario · %s contados · %s ajustados',
      v_counted_n,
      v_adjusted_n
    ),
    jsonb_build_object(
      'counted', v_counted_n,
      'adjusted', v_adjusted_n,
      'unchanged', v_unchanged_n,
      'reason', v_reason
    )
  );

  return jsonb_build_object(
    'counted', v_counted_n,
    'adjusted', v_adjusted_n,
    'unchanged', v_unchanged_n,
    'reason', v_reason,
    'movements', v_movements
  );
end;
$$;

revoke all on function public.business_plan_status(uuid) from public;
revoke all on function public.business_has_pro_access(uuid) from public;
revoke all on function public.build_business_entitlements(uuid) from public;
revoke all on function public.get_business_entitlements() from public;
revoke all on function public.require_pro_feature(text) from public;
revoke all on function public.create_business(text, text, text, text, text) from public;
revoke all on function public.staff_upsert(uuid, text, text, text, boolean) from public;
revoke all on function public.list_audit_events(integer) from public;
revoke all on function public.apply_inventory_count(jsonb, text) from public;

grant execute on function public.get_business_entitlements() to anon, authenticated;
grant execute on function public.create_business(text, text, text, text, text) to anon, authenticated;
grant execute on function public.staff_upsert(uuid, text, text, text, boolean) to anon, authenticated;
grant execute on function public.list_audit_events(integer) to anon, authenticated;
grant execute on function public.apply_inventory_count(jsonb, text) to anon, authenticated;

-- <<< END 019_billing_entitlements.sql

-- >>> BEGIN 020_default_settings_off.sql
-- Defaults de caja desactivados para negocios nuevos.
-- Pegá este archivo en Supabase → SQL Editor → Run (después de 019).

create or replace function public.default_pos_settings_data(p_name text)
returns jsonb
language sql
immutable
as $$
  select jsonb_build_object(
    'businessName', coalesce(nullif(trim(p_name), ''), 'Ventas'),
    'tagline', 'Punto de venta',
    'lowStockThreshold', 5,
    'receiptFooter', 'Comprobante interno, no fiscal',
    'enabledPayments', jsonb_build_array('efectivo', 'debito', 'credito', 'transferencia'),
    'showScanHints', false,
    'scanToastMs', 2500,
    'defaultCategory', 'General',
    'suggestedCategories', jsonb_build_array('Bebidas', 'Golosinas', 'Snacks', 'Almacén', 'General'),
    'defaultStock', 1,
    'showRestoreExamples', true,
    'cashShiftsEnabled', false,
    'kioskModeEnabled', false,
    'autoPrintReceipt', false,
    'discountsEnabled', false,
    'maxDiscountPercent', 50,
    'requirePinAbovePercent', 10
  );
$$;

-- <<< END 020_default_settings_off.sql

-- >>> BEGIN 021_subscription_ends_at.sql
-- Vencimiento de suscripción Pro (para recordatorio de renovación).
-- Pegá este archivo en Supabase → SQL Editor → Run (después de 020).

alter table public.businesses
  add column if not exists subscription_ends_at timestamptz;

create or replace function public.build_business_entitlements(p_business_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_status text;
  v_trial timestamptz;
  v_subscription_ends timestamptz;
  v_pro boolean;
begin
  v_status := public.business_plan_status(p_business_id);
  select trial_ends_at, subscription_ends_at
  into v_trial, v_subscription_ends
  from public.businesses
  where id = p_business_id;
  v_pro := v_status in ('pro', 'trial');

  return jsonb_build_object(
    'status', v_status,
    'trial_ends_at', v_trial,
    'subscription_ends_at', v_subscription_ends,
    'staff_limit', case when v_pro then null else 2 end,
    'features', jsonb_build_object(
      'inventory', v_pro,
      'audit', v_pro,
      'export', v_pro,
      'unlimited_staff', v_pro
    )
  );
end;
$$;

-- <<< END 021_subscription_ends_at.sql

-- >>> BEGIN 022_block_sales_on_expired_subscription.sql
-- Bloquea ventas nuevas si el Pro ya venció (aunque saquen el modal en el cliente).
-- Pegá este archivo en Supabase → SQL Editor → Run (después de 021).

create or replace function public.business_subscription_expired(p_business_id uuid)
returns boolean
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_status text;
  v_ends timestamptz;
begin
  if p_business_id is null then
    return false;
  end if;

  v_status := public.business_plan_status(p_business_id);
  if v_status <> 'pro' then
    return false;
  end if;

  select subscription_ends_at
  into v_ends
  from public.businesses
  where id = p_business_id;

  if v_ends is null then
    return false;
  end if;

  -- Misma idea que el cliente: vencido si la fecha de fin es anterior a hoy (UTC).
  return (v_ends at time zone 'utc')::date < (now() at time zone 'utc')::date;
end;
$$;

create or replace function public.enforce_active_subscription_on_sale()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if public.business_subscription_expired(new.business_id) then
    raise exception 'Tu suscripción Pro venció. Renová para seguir cobrando.';
  end if;
  return new;
end;
$$;

drop trigger if exists sales_require_active_subscription on public.sales;
create trigger sales_require_active_subscription
  before insert on public.sales
  for each row
  execute function public.enforce_active_subscription_on_sale();

revoke all on function public.business_subscription_expired(uuid) from public;
revoke all on function public.enforce_active_subscription_on_sale() from public;

grant execute on function public.business_subscription_expired(uuid) to anon, authenticated;

-- <<< END 022_block_sales_on_expired_subscription.sql

-- >>> BEGIN 023_mercadopago_billing.sql
-- Billing Mercado Pago: suscripciones Pro + eventos de webhook.
-- Pegá este archivo en Supabase → SQL Editor → Run (después de 022).

alter table public.businesses
  add column if not exists mp_preapproval_id text,
  add column if not exists subscription_status text;

do $$
begin
  if not exists (
    select 1 from pg_constraint where conname = 'businesses_subscription_status_check'
  ) then
    alter table public.businesses
      add constraint businesses_subscription_status_check
      check (
        subscription_status is null
        or subscription_status in ('pending', 'authorized', 'paused', 'cancelled')
      );
  end if;
end $$;

create table if not exists public.billing_subscriptions (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses (id) on delete cascade,
  mp_preapproval_id text,
  mp_plan_id text,
  status text not null default 'pending'
    check (status in ('pending', 'authorized', 'paused', 'cancelled')),
  payer_email text,
  external_reference text not null,
  checkout_url text,
  current_period_ends_at timestamptz,
  last_payment_at timestamptz,
  raw jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create unique index if not exists billing_subscriptions_mp_preapproval_uidx
  on public.billing_subscriptions (mp_preapproval_id)
  where mp_preapproval_id is not null;

create index if not exists billing_subscriptions_business_id_idx
  on public.billing_subscriptions (business_id, created_at desc);

create index if not exists billing_subscriptions_external_reference_idx
  on public.billing_subscriptions (external_reference);

create table if not exists public.billing_events (
  id uuid primary key default gen_random_uuid(),
  mp_event_id text not null,
  topic text not null,
  payload jsonb not null default '{}'::jsonb,
  processed_at timestamptz not null default now(),
  constraint billing_events_mp_event_id_key unique (mp_event_id)
);

create index if not exists billing_events_topic_idx
  on public.billing_events (topic, processed_at desc);

alter table public.billing_subscriptions enable row level security;
alter table public.billing_events enable row level security;

drop policy if exists billing_subscriptions_deny_all on public.billing_subscriptions;
create policy billing_subscriptions_deny_all on public.billing_subscriptions
  for all using (false) with check (false);

drop policy if exists billing_events_deny_all on public.billing_events;
create policy billing_events_deny_all on public.billing_events
  for all using (false) with check (false);

create or replace function public.billing_external_reference(p_business_id uuid)
returns text
language sql
immutable
as $$
  select 'biz:' || p_business_id::text;
$$;

create or replace function public.prepare_mp_checkout(p_session_token uuid, p_payer_email text default null)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_staff public.staff%rowtype;
  v_business public.businesses%rowtype;
  v_email text;
  v_existing public.billing_subscriptions%rowtype;
begin
  if p_session_token is null then
    raise exception 'Tenés que iniciar sesión';
  end if;

  select s.*
  into v_staff
  from public.staff_sessions sess
  join public.staff s on s.id = sess.staff_id
  where sess.token = p_session_token
    and sess.expires_at > now()
    and s.active
  limit 1;

  if v_staff.id is null then
    raise exception 'Tenés que iniciar sesión';
  end if;
  if v_staff.role is distinct from 'admin' then
    raise exception 'Solo un administrador puede suscribirse a Pro';
  end if;

  select * into v_business from public.businesses where id = v_staff.business_id;
  if v_business.id is null then
    raise exception 'Negocio no encontrado';
  end if;

  v_email := nullif(trim(lower(coalesce(p_payer_email, ''))), '');
  if v_email is null then
    v_email := nullif(trim(lower(coalesce(v_business.email, ''))), '');
  end if;
  if v_email is null then
    v_email := nullif(trim(lower(coalesce(v_staff.email, ''))), '');
  end if;
  if v_email is null or v_email !~* '^[a-z0-9._%+\-]+@[a-z0-9.\-]+\.[a-z]{2,}$' then
    raise exception 'Configurá un email de facturación válido (Configuración → Negocio) antes de pagar';
  end if;

  select *
  into v_existing
  from public.billing_subscriptions
  where business_id = v_business.id
    and status = 'authorized'
  order by updated_at desc
  limit 1;

  if v_existing.id is not null
     and v_business.plan = 'pro'
     and (
       v_business.subscription_ends_at is null
       or (v_business.subscription_ends_at at time zone 'utc')::date
          >= (now() at time zone 'utc')::date
     ) then
    return jsonb_build_object(
      'already_active', true,
      'business_id', v_business.id,
      'business_code', v_business.code,
      'business_name', v_business.name,
      'payer_email', v_email,
      'external_reference', public.billing_external_reference(v_business.id),
      'mp_preapproval_id', v_existing.mp_preapproval_id,
      'subscription_status', v_existing.status,
      'subscription_ends_at', v_business.subscription_ends_at
    );
  end if;

  return jsonb_build_object(
    'already_active', false,
    'business_id', v_business.id,
    'business_code', v_business.code,
    'business_name', v_business.name,
    'payer_email', v_email,
    'external_reference', public.billing_external_reference(v_business.id),
    'mp_preapproval_id', v_business.mp_preapproval_id,
    'subscription_status', v_business.subscription_status,
    'subscription_ends_at', v_business.subscription_ends_at
  );
end;
$$;

create or replace function public.get_billing_status()
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_biz uuid;
  v_business public.businesses%rowtype;
  v_sub public.billing_subscriptions%rowtype;
begin
  v_biz := public.require_business();
  if public.current_staff_role() is distinct from 'admin' then
    raise exception 'Solo un administrador puede ver el estado de facturación';
  end if;

  select * into v_business from public.businesses where id = v_biz;

  select *
  into v_sub
  from public.billing_subscriptions
  where business_id = v_biz
  order by
    case status
      when 'authorized' then 0
      when 'pending' then 1
      when 'paused' then 2
      else 3
    end,
    updated_at desc
  limit 1;

  return jsonb_build_object(
    'plan', v_business.plan,
    'subscription_status', v_business.subscription_status,
    'subscription_ends_at', v_business.subscription_ends_at,
    'mp_preapproval_id', v_business.mp_preapproval_id,
    'latest', case
      when v_sub.id is null then null
      else jsonb_build_object(
        'id', v_sub.id,
        'status', v_sub.status,
        'mp_preapproval_id', v_sub.mp_preapproval_id,
        'payer_email', v_sub.payer_email,
        'current_period_ends_at', v_sub.current_period_ends_at,
        'last_payment_at', v_sub.last_payment_at,
        'checkout_url', v_sub.checkout_url,
        'updated_at', v_sub.updated_at
      )
    end
  );
end;
$$;

create or replace function public.record_billing_checkout(
  p_business_id uuid,
  p_external_reference text,
  p_payer_email text,
  p_mp_preapproval_id text,
  p_mp_plan_id text,
  p_checkout_url text,
  p_status text default 'pending',
  p_raw jsonb default '{}'::jsonb
)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_id uuid;
  v_status text := coalesce(nullif(trim(p_status), ''), 'pending');
begin
  if p_business_id is null then
    raise exception 'business_id requerido';
  end if;
  if v_status not in ('pending', 'authorized', 'paused', 'cancelled') then
    raise exception 'Estado de suscripción inválido';
  end if;

  insert into public.billing_subscriptions (
    business_id,
    mp_preapproval_id,
    mp_plan_id,
    status,
    payer_email,
    external_reference,
    checkout_url,
    raw
  )
  values (
    p_business_id,
    nullif(trim(p_mp_preapproval_id), ''),
    nullif(trim(p_mp_plan_id), ''),
    v_status,
    nullif(trim(lower(p_payer_email)), ''),
    coalesce(nullif(trim(p_external_reference), ''), public.billing_external_reference(p_business_id)),
    nullif(trim(p_checkout_url), ''),
    coalesce(p_raw, '{}'::jsonb)
  )
  returning id into v_id;

  update public.businesses
  set
    mp_preapproval_id = coalesce(nullif(trim(p_mp_preapproval_id), ''), mp_preapproval_id),
    subscription_status = v_status,
    plan_updated_at = now()
  where id = p_business_id;

  return v_id;
end;
$$;

create or replace function public.claim_billing_event(
  p_mp_event_id text,
  p_topic text,
  p_payload jsonb default '{}'::jsonb
)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
declare
  v_inserted boolean := false;
begin
  if nullif(trim(p_mp_event_id), '') is null then
    return false;
  end if;

  begin
    insert into public.billing_events (mp_event_id, topic, payload)
    values (
      trim(p_mp_event_id),
      coalesce(nullif(trim(p_topic), ''), 'unknown'),
      coalesce(p_payload, '{}'::jsonb)
    );
    v_inserted := true;
  exception
    when unique_violation then
      v_inserted := false;
  end;

  return v_inserted;
end;
$$;

create or replace function public.apply_mp_subscription_state(
  p_external_reference text,
  p_mp_preapproval_id text,
  p_status text,
  p_period_ends_at timestamptz default null,
  p_last_payment_at timestamptz default null,
  p_payer_email text default null,
  p_mp_plan_id text default null,
  p_raw jsonb default '{}'::jsonb
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_business_id uuid;
  v_status text := lower(trim(coalesce(p_status, '')));
  v_ref text := trim(coalesce(p_external_reference, ''));
  v_sub_id uuid;
  v_activate boolean := false;
  v_ends timestamptz;
begin
  if v_status not in ('pending', 'authorized', 'paused', 'cancelled') then
    raise exception 'Estado de suscripción inválido: %', p_status;
  end if;

  if v_ref like 'biz:%' then
    begin
      v_business_id := substr(v_ref, 5)::uuid;
    exception
      when others then
        v_business_id := null;
    end;
  end if;

  if v_business_id is null and nullif(trim(p_mp_preapproval_id), '') is not null then
    select business_id into v_business_id
    from public.billing_subscriptions
    where mp_preapproval_id = trim(p_mp_preapproval_id)
    order by updated_at desc
    limit 1;
  end if;

  if v_business_id is null then
    raise exception 'No se pudo resolver el negocio para la suscripción';
  end if;

  v_ends := p_period_ends_at;
  if v_status = 'authorized' then
    v_activate := true;
    if v_ends is null then
      v_ends := now() + interval '1 month';
    end if;
  end if;

  if nullif(trim(p_mp_preapproval_id), '') is not null then
    update public.billing_subscriptions
    set
      status = v_status,
      mp_plan_id = coalesce(nullif(trim(p_mp_plan_id), ''), mp_plan_id),
      payer_email = coalesce(nullif(trim(lower(coalesce(p_payer_email, ''))), ''), payer_email),
      current_period_ends_at = coalesce(v_ends, current_period_ends_at),
      last_payment_at = coalesce(p_last_payment_at, last_payment_at),
      raw = coalesce(p_raw, raw),
      updated_at = now()
    where mp_preapproval_id = trim(p_mp_preapproval_id)
    returning id into v_sub_id;
  end if;

  if v_sub_id is null then
    select id into v_sub_id
    from public.billing_subscriptions
    where business_id = v_business_id
      and status = 'pending'
    order by created_at desc
    limit 1;
  end if;

  if v_sub_id is not null then
    update public.billing_subscriptions
    set
      mp_preapproval_id = coalesce(nullif(trim(p_mp_preapproval_id), ''), mp_preapproval_id),
      mp_plan_id = coalesce(nullif(trim(p_mp_plan_id), ''), mp_plan_id),
      status = v_status,
      payer_email = coalesce(nullif(trim(lower(coalesce(p_payer_email, ''))), ''), payer_email),
      current_period_ends_at = coalesce(v_ends, current_period_ends_at),
      last_payment_at = coalesce(p_last_payment_at, last_payment_at),
      raw = coalesce(p_raw, raw),
      updated_at = now()
    where id = v_sub_id;
  else
    insert into public.billing_subscriptions (
      business_id,
      mp_preapproval_id,
      mp_plan_id,
      status,
      payer_email,
      external_reference,
      current_period_ends_at,
      last_payment_at,
      raw
    )
    values (
      v_business_id,
      nullif(trim(p_mp_preapproval_id), ''),
      nullif(trim(p_mp_plan_id), ''),
      v_status,
      nullif(trim(lower(coalesce(p_payer_email, ''))), ''),
      coalesce(nullif(v_ref, ''), public.billing_external_reference(v_business_id)),
      v_ends,
      p_last_payment_at,
      coalesce(p_raw, '{}'::jsonb)
    )
    returning id into v_sub_id;
  end if;

  if v_activate then
    update public.businesses
    set
      plan = 'pro',
      subscription_ends_at = v_ends,
      mp_preapproval_id = coalesce(nullif(trim(p_mp_preapproval_id), ''), mp_preapproval_id),
      subscription_status = 'authorized',
      plan_updated_at = now()
    where id = v_business_id;
  elsif v_status in ('cancelled', 'paused') then
    update public.businesses
    set
      mp_preapproval_id = coalesce(nullif(trim(p_mp_preapproval_id), ''), mp_preapproval_id),
      subscription_status = v_status,
      -- Mantener Pro hasta fin de período ya pagado; 022 bloquea ventas al vencer.
      subscription_ends_at = coalesce(v_ends, subscription_ends_at),
      plan_updated_at = now()
    where id = v_business_id;
  else
    update public.businesses
    set
      mp_preapproval_id = coalesce(nullif(trim(p_mp_preapproval_id), ''), mp_preapproval_id),
      subscription_status = v_status,
      plan_updated_at = now()
    where id = v_business_id;
  end if;

  -- Si el período ya venció y no está authorized, bajar a free.
  if v_status in ('cancelled', 'paused')
     and exists (
       select 1
       from public.businesses b
       where b.id = v_business_id
         and b.subscription_ends_at is not null
         and (b.subscription_ends_at at time zone 'utc')::date
             < (now() at time zone 'utc')::date
     ) then
    update public.businesses
    set
      plan = 'free',
      plan_updated_at = now()
    where id = v_business_id
      and code is distinct from 'DEMO';
  end if;

  return jsonb_build_object(
    'business_id', v_business_id,
    'subscription_id', v_sub_id,
    'status', v_status,
    'activated', v_activate,
    'period_ends_at', v_ends
  );
end;
$$;

-- Incluir subscription_status en entitlements para la UI.
create or replace function public.build_business_entitlements(p_business_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_status text;
  v_trial timestamptz;
  v_subscription_ends timestamptz;
  v_subscription_status text;
  v_pro boolean;
begin
  v_status := public.business_plan_status(p_business_id);
  select trial_ends_at, subscription_ends_at, subscription_status
  into v_trial, v_subscription_ends, v_subscription_status
  from public.businesses
  where id = p_business_id;
  v_pro := v_status in ('pro', 'trial');

  return jsonb_build_object(
    'status', v_status,
    'trial_ends_at', v_trial,
    'subscription_ends_at', v_subscription_ends,
    'subscription_status', v_subscription_status,
    'staff_limit', case when v_pro then null else 2 end,
    'features', jsonb_build_object(
      'inventory', v_pro,
      'audit', v_pro,
      'export', v_pro,
      'unlimited_staff', v_pro
    )
  );
end;
$$;

revoke all on function public.billing_external_reference(uuid) from public;
revoke all on function public.prepare_mp_checkout(uuid, text) from public;
revoke all on function public.get_billing_status() from public;
revoke all on function public.record_billing_checkout(uuid, text, text, text, text, text, text, jsonb) from public;
revoke all on function public.claim_billing_event(text, text, jsonb) from public;
revoke all on function public.apply_mp_subscription_state(text, text, text, timestamptz, timestamptz, text, text, jsonb) from public;

grant execute on function public.prepare_mp_checkout(uuid, text) to service_role;
grant execute on function public.get_billing_status() to anon, authenticated;
grant execute on function public.record_billing_checkout(uuid, text, text, text, text, text, text, jsonb) to service_role;
grant execute on function public.claim_billing_event(text, text, jsonb) to service_role;
grant execute on function public.apply_mp_subscription_state(text, text, text, timestamptz, timestamptz, text, text, jsonb) to service_role;

-- <<< END 023_mercadopago_billing.sql

-- >>> BEGIN 024_trial_pro_only.sql
-- Sin plan Free usable: solo Trial Pro (14 días) o Pro pago.
-- Después del trial (o Pro vencido) el estado es 'expired' y se bloquean ventas.
-- Pegá este archivo en Supabase → SQL Editor → Run (después de 023).

create or replace function public.business_plan_status(p_business_id uuid)
returns text
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_plan text;
  v_trial timestamptz;
  v_ends timestamptz;
  v_code text;
begin
  if p_business_id is null then
    return 'expired';
  end if;

  select plan, trial_ends_at, subscription_ends_at, code
  into v_plan, v_trial, v_ends, v_code
  from public.businesses
  where id = p_business_id;

  if v_code is null then
    return 'expired';
  end if;

  if v_code = 'DEMO' then
    return 'pro';
  end if;

  -- plan='pro' en storage: activo salvo que el período ya haya vencido.
  if v_plan = 'pro' then
    if v_ends is not null
       and (v_ends at time zone 'utc')::date < (now() at time zone 'utc')::date then
      return 'expired';
    end if;
    return 'pro';
  end if;

  -- plan='free' en storage = aún no suscripto (no es un tier usable).
  if v_trial is not null and v_trial > now() then
    return 'trial';
  end if;

  return 'expired';
end;
$$;

create or replace function public.business_has_pro_access(p_business_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select public.business_plan_status(p_business_id) in ('pro', 'trial');
$$;

-- True si no hay acceso operativo (trial terminado o Pro vencido).
create or replace function public.business_subscription_expired(p_business_id uuid)
returns boolean
language plpgsql
stable
security definer
set search_path = public
as $$
begin
  if p_business_id is null then
    return false;
  end if;
  return public.business_plan_status(p_business_id) = 'expired';
end;
$$;

create or replace function public.enforce_active_subscription_on_sale()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if public.business_subscription_expired(new.business_id) then
    raise exception 'Tu prueba o suscripción Pro venció. Suscribite para seguir cobrando.';
  end if;
  return new;
end;
$$;

create or replace function public.build_business_entitlements(p_business_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_status text;
  v_trial timestamptz;
  v_subscription_ends timestamptz;
  v_subscription_status text;
  v_pro boolean;
begin
  v_status := public.business_plan_status(p_business_id);
  select trial_ends_at, subscription_ends_at, subscription_status
  into v_trial, v_subscription_ends, v_subscription_status
  from public.businesses
  where id = p_business_id;
  v_pro := v_status in ('pro', 'trial');

  return jsonb_build_object(
    'status', v_status,
    'trial_ends_at', v_trial,
    'subscription_ends_at', v_subscription_ends,
    'subscription_status', v_subscription_status,
    'staff_limit', null,
    'features', jsonb_build_object(
      'inventory', v_pro,
      'audit', v_pro,
      'export', v_pro,
      'unlimited_staff', v_pro
    )
  );
end;
$$;

create or replace function public.require_pro_feature(p_feature text)
returns void
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_biz uuid;
  v_status text;
begin
  v_biz := public.require_business();
  if public.business_has_pro_access(v_biz) then
    return;
  end if;

  v_status := public.business_plan_status(v_biz);
  if p_feature = 'inventory' then
    raise exception 'El inventario físico es del plan Pro. Tu acceso actual es %.', v_status;
  elsif p_feature = 'audit' then
    raise exception 'La auditoría es del plan Pro. Tu acceso actual es %.', v_status;
  elsif p_feature = 'unlimited_staff' then
    raise exception 'Los usuarios ilimitados son del plan Pro. Suscribite para continuar.';
  elsif p_feature = 'export' then
    raise exception 'Los exportes son del plan Pro. Tu acceso actual es %.', v_status;
  else
    raise exception 'Esa función es del plan Pro. Tu acceso actual es %.', v_status;
  end if;
end;
$$;

-- Sin tope de 2 usuarios Free: en trial/pro no hay límite; si expired, igual se puede administrar.
create or replace function public.staff_upsert(
  p_id uuid,
  p_name text,
  p_role text,
  p_pin text,
  p_active boolean
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_name text;
  v_role public.staff_role;
  v_staff public.staff;
  v_admin_count integer;
  v_biz uuid;
  v_active boolean;
begin
  perform public.require_admin();
  v_biz := public.require_business();
  v_name := trim(p_name);
  if v_name = '' or length(v_name) > 60 then
    raise exception 'Ingresá un nombre válido';
  end if;

  if p_role not in ('admin', 'cajero') then
    raise exception 'Rol inválido';
  end if;
  v_role := p_role::public.staff_role;
  v_active := coalesce(p_active, true);

  if p_id is null then
    if p_pin is null then
      raise exception 'Ingresá una contraseña para el usuario nuevo';
    end if;
    perform public.validate_staff_pin(p_pin);

    insert into public.staff (business_id, name, role, pin_hash, active)
    values (v_biz, v_name, v_role, public.hash_staff_pin(p_pin), v_active)
    returning * into v_staff;
  else
    select * into v_staff
    from public.staff
    where id = p_id and business_id = v_biz;
    if v_staff.id is null then
      raise exception 'Usuario no encontrado';
    end if;

    if v_staff.role = 'admin' and (v_role = 'cajero' or v_active = false) then
      select count(*) into v_admin_count
      from public.staff
      where role = 'admin' and active and id <> p_id and business_id = v_biz;
      if v_admin_count = 0 then
        raise exception 'Tiene que quedar al menos un administrador activo';
      end if;
    end if;

    if p_pin is not null and length(trim(p_pin)) > 0 then
      perform public.validate_staff_pin(p_pin);
      update public.staff
      set
        name = v_name,
        role = v_role,
        active = v_active,
        pin_hash = public.hash_staff_pin(p_pin),
        updated_at = now()
      where id = p_id and business_id = v_biz
      returning * into v_staff;
    else
      update public.staff
      set
        name = v_name,
        role = v_role,
        active = v_active,
        updated_at = now()
      where id = p_id and business_id = v_biz
      returning * into v_staff;
    end if;

    if v_active = false then
      delete from public.staff_sessions where staff_id = p_id;
    end if;
  end if;

  return jsonb_build_object(
    'id', v_staff.id,
    'name', v_staff.name,
    'role', v_staff.role,
    'active', v_staff.active,
    'created_at', v_staff.created_at
  );
end;
$$;

comment on function public.business_plan_status(uuid) is
  'trial | pro | expired. plan=free en businesses solo significa no suscripto.';

-- <<< END 024_trial_pro_only.sql

-- >>> BEGIN 025_staff_ui_language.sql
-- Idioma de UI por usuario de staff (es | en). Default: es.
-- Pegá este archivo en Supabase → SQL Editor → Run (después de 024).

alter table public.staff
  add column if not exists ui_language text;

update public.staff
set ui_language = 'es'
where ui_language is null;

alter table public.staff
  alter column ui_language set default 'es',
  alter column ui_language set not null;

do $$
begin
  if not exists (
    select 1 from pg_constraint where conname = 'staff_ui_language_check'
  ) then
    alter table public.staff
      add constraint staff_ui_language_check check (ui_language in ('es', 'en'));
  end if;
end;
$$;

create or replace function public.staff_session_payload(
  p_token uuid,
  p_expires timestamptz,
  p_staff public.staff
)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_business public.businesses;
  v_lang text;
begin
  select * into v_business from public.businesses where id = p_staff.business_id;
  v_lang := coalesce(nullif(trim(p_staff.ui_language), ''), 'es');
  if v_lang not in ('es', 'en') then
    v_lang := 'es';
  end if;

  return jsonb_build_object(
    'token', p_token,
    'expires_at', p_expires,
    'staff', jsonb_build_object(
      'id', p_staff.id,
      'name', p_staff.name,
      'role', p_staff.role,
      'ui_language', v_lang
    ),
    'business', case
      when v_business.id is null then null
      else public.business_payload(v_business)
    end,
    'entitlements', public.build_business_entitlements(p_staff.business_id)
  );
end;
$$;

create or replace function public.update_own_ui_language(p_language text)
returns text
language plpgsql
security definer
set search_path = public
as $$
declare
  v_staff_id uuid;
  v_lang text;
begin
  v_staff_id := public.require_staff();
  v_lang := lower(trim(coalesce(p_language, '')));
  if v_lang not in ('es', 'en') then
    raise exception 'Idioma inválido';
  end if;

  update public.staff
  set
    ui_language = v_lang,
    updated_at = now()
  where id = v_staff_id and active;

  if not found then
    raise exception 'Usuario no encontrado';
  end if;

  return v_lang;
end;
$$;

revoke all on function public.update_own_ui_language(text) from public;
grant execute on function public.update_own_ui_language(text) to anon, authenticated;

-- <<< END 025_staff_ui_language.sql
