-- =====================================================================
-- Turnero SaaS · Schema baseline (instalación nueva)
--
-- 1) Ejecutá este archivo en el SQL Editor de Supabase.
-- 2) Ejecutá supabase/migrations/20261130_hardening_and_payments.sql
-- 3) Ejecutá supabase/migrations/20261202_product_improvements.sql
--
-- Las migraciones son idempotentes y agregan RPCs, pagos, cancelación,
-- staff, analytics y cron. Este baseline ya evita policies inseguras
-- sobre appointments (la reserva pública va por RPC).
-- =====================================================================

create extension if not exists "pgcrypto";
create extension if not exists "btree_gist";

create table public.tenants (
  id uuid primary key default gen_random_uuid(),
  user_id uuid references auth.users(id) on delete cascade not null,
  business_name text not null,
  slug text unique not null,
  phone text,
  allow_station_choice boolean not null default true,
  subscription_plan text not null default 'trial',
  subscription_status text not null default 'active',
  require_deposit boolean not null default false,
  default_deposit_amount numeric(10,2) not null default 0,
  timezone text not null default 'America/Argentina/Buenos_Aires',
  booking_window_days int not null default 14 check (booking_window_days between 7 and 60),
  logo_url text,
  address text,
  created_at timestamptz not null default now(),
  constraint tenants_slug_reserved check (
    slug not in ('login', 'admin', 'api', 'assets', 'cancel', 'analytics', 'staff', 'pago', 'confirmacion')
  )
);

create table public.stations (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid references public.tenants(id) on delete cascade not null,
  name text not null,
  is_active boolean not null default true,
  created_at timestamptz not null default now()
);

create table public.services (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid references public.tenants(id) on delete cascade not null,
  name text not null,
  duration_minutes int not null check (duration_minutes >= 15),
  price numeric(10,2) not null default 0,
  require_deposit boolean,
  deposit_amount numeric(10,2) not null default 0,
  is_active boolean not null default true,
  created_at timestamptz not null default now()
);

create table public.schedules (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid references public.tenants(id) on delete cascade not null,
  station_id uuid references public.stations(id) on delete cascade,
  day_of_week int not null check (day_of_week between 0 and 6),
  start_time time not null,
  end_time time not null,
  check (end_time > start_time)
);

create table public.appointments (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid references public.tenants(id) on delete cascade not null,
  station_id uuid references public.stations(id) on delete restrict not null,
  service_id uuid references public.services(id) on delete restrict not null,
  client_name text not null,
  client_phone text not null,
  date date not null,
  start_time time not null,
  end_time time not null,
  status text not null default 'confirmed'
    check (status in ('pending', 'pending_payment', 'confirmed', 'cancelled')),
  payment_status text not null default 'not_required'
    check (payment_status in ('not_required', 'pending', 'paid', 'refund_needed')),
  deposit_amount numeric(10,2) not null default 0,
  expires_at timestamptz,
  mp_preference_id text,
  mp_init_point text,
  mp_payment_id text,
  reminder_sent boolean not null default false,
  cancel_token uuid default gen_random_uuid(),
  created_at timestamptz not null default now(),
  exclude using gist (
    station_id with =,
    date with =,
    tsrange((date + start_time), (date + end_time), '[)') with &&
  ) where (status <> 'cancelled')
);

create unique index idx_appointments_cancel_token
  on public.appointments (cancel_token) where cancel_token is not null;
create index idx_appointments_tenant_date on public.appointments(tenant_id, date);
create index idx_appointments_pending_expiry
  on public.appointments (expires_at) where status = 'pending_payment';
create index idx_appointments_phone on public.appointments (tenant_id, client_phone);
create index idx_schedules_tenant_day on public.schedules(tenant_id, day_of_week);

create table public.tenant_members (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid references public.tenants(id) on delete cascade not null,
  user_id uuid references auth.users(id) on delete cascade not null,
  role text not null default 'staff' check (role in ('owner', 'staff')),
  created_at timestamptz not null default now(),
  unique (tenant_id, user_id)
);

alter table public.tenants enable row level security;
alter table public.stations enable row level security;
alter table public.services enable row level security;
alter table public.schedules enable row level security;
alter table public.appointments enable row level security;
alter table public.tenant_members enable row level security;

-- Lectura pública del catálogo (sin PII de clientes ni appointments)
create policy "Public read stations" on public.stations for select using (is_active = true);
create policy "Public read services" on public.services for select using (is_active = true);
create policy "Public read schedules" on public.schedules for select using (true);

-- Dueño
create policy "Owner manage tenant" on public.tenants for all
  using (auth.uid() = user_id) with check (auth.uid() = user_id);
create policy "Owner manage stations" on public.stations for all
  using (tenant_id in (select id from public.tenants where user_id = auth.uid()));
create policy "Owner manage services" on public.services for all
  using (tenant_id in (select id from public.tenants where user_id = auth.uid()));
create policy "Owner manage schedules" on public.schedules for all
  using (tenant_id in (select id from public.tenants where user_id = auth.uid()));
create policy "Owner manage appointments" on public.appointments for all
  using (tenant_id in (select id from public.tenants where user_id = auth.uid()));
create policy "Owner manage members" on public.tenant_members for all
  using (tenant_id in (select id from public.tenants where user_id = auth.uid()))
  with check (tenant_id in (select id from public.tenants where user_id = auth.uid()));
create policy "Member read self" on public.tenant_members for select
  using (user_id = auth.uid());

-- Vista pública (se recrea/amplía en las migraciones)
create or replace view public.tenants_public as
  select id, business_name, slug, phone, allow_station_choice,
         require_deposit, default_deposit_amount, timezone,
         booking_window_days, logo_url, address
  from public.tenants
  where subscription_status = 'active';

grant select on public.tenants_public to anon, authenticated;
