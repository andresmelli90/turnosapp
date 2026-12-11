-- =====================================================================
-- NivaFacturación on shared tenants (option 2)
-- Reuses public.tenants from Turnos; adds AFIP columns + invoice tables.
-- =====================================================================

alter table public.tenants
  add column if not exists afip_environment text not null default 'dev';

do $$
begin
  if not exists (
    select 1 from pg_constraint where conname = 'tenants_afip_environment_check'
  ) then
    alter table public.tenants
      add constraint tenants_afip_environment_check
      check (afip_environment in ('dev', 'prod'));
  end if;
end $$;

-- Emisor fiscal
create table if not exists public.emitters (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  cuit text not null,
  legal_name text not null,
  trade_name text,
  iva_condition text not null,
  address text,
  punto_venta int not null default 1,
  iibb text,
  start_date date,
  created_at timestamptz not null default now(),
  unique (tenant_id)
);

create table if not exists public.afip_credentials (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  cert_pem text,
  key_pem text,
  use_sdk_sandbox boolean not null default true,
  created_at timestamptz not null default now(),
  unique (tenant_id)
);

create table if not exists public.customers (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  name text not null,
  doc_type int not null default 99,
  doc_number text not null default '0',
  iva_condition text not null default 'cf',
  email text,
  address text,
  created_at timestamptz not null default now()
);

create table if not exists public.invoices (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  customer_id uuid references public.customers(id) on delete set null,
  voucher_type int not null,
  punto_venta int not null,
  number int,
  concept int not null default 1,
  status text not null default 'draft',
  net_amount numeric(14,2) not null default 0,
  iva_amount numeric(14,2) not null default 0,
  total_amount numeric(14,2) not null default 0,
  cae text,
  cae_due date,
  pdf_url text,
  qr_data text,
  related_invoice_id uuid references public.invoices(id) on delete set null,
  notes text,
  afip_response jsonb,
  issued_at timestamptz,
  created_at timestamptz not null default now()
);

create table if not exists public.invoice_items (
  id uuid primary key default gen_random_uuid(),
  invoice_id uuid not null references public.invoices(id) on delete cascade,
  description text not null,
  quantity numeric(14,4) not null default 1,
  unit_price numeric(14,2) not null default 0,
  iva_rate_id int not null default 5,
  net_amount numeric(14,2) not null default 0,
  iva_amount numeric(14,2) not null default 0,
  total_amount numeric(14,2) not null default 0,
  sort_order int not null default 0
);

create index if not exists invoices_tenant_created_idx on public.invoices (tenant_id, created_at desc);
create index if not exists customers_tenant_idx on public.customers (tenant_id);

-- Owner/member helper used by Facturación RLS (and useful elsewhere)
create or replace function public.user_tenant_id()
returns uuid
language sql
stable
security definer
set search_path = public
as $$
  select t.id
  from public.tenants t
  where t.user_id = auth.uid()
  order by t.created_at asc
  limit 1;
$$;

alter table public.emitters enable row level security;
alter table public.afip_credentials enable row level security;
alter table public.customers enable row level security;
alter table public.invoices enable row level security;
alter table public.invoice_items enable row level security;

drop policy if exists emitters_tenant on public.emitters;
create policy emitters_tenant on public.emitters
  for all using (public.is_tenant_member(tenant_id))
  with check (public.is_tenant_member(tenant_id));

drop policy if exists credentials_tenant_select on public.afip_credentials;
create policy credentials_tenant_select on public.afip_credentials
  for select using (public.is_tenant_member(tenant_id));

drop policy if exists credentials_tenant_upsert on public.afip_credentials;
create policy credentials_tenant_upsert on public.afip_credentials
  for insert with check (public.is_tenant_member(tenant_id));

drop policy if exists credentials_tenant_update on public.afip_credentials;
create policy credentials_tenant_update on public.afip_credentials
  for update using (public.is_tenant_member(tenant_id));

drop policy if exists customers_tenant on public.customers;
create policy customers_tenant on public.customers
  for all using (public.is_tenant_member(tenant_id))
  with check (public.is_tenant_member(tenant_id));

drop policy if exists invoices_tenant on public.invoices;
create policy invoices_tenant on public.invoices
  for all using (public.is_tenant_member(tenant_id))
  with check (public.is_tenant_member(tenant_id));

drop policy if exists invoice_items_tenant on public.invoice_items;
create policy invoice_items_tenant on public.invoice_items
  for all using (
    exists (
      select 1 from public.invoices i
      where i.id = invoice_id and public.is_tenant_member(i.tenant_id)
    )
  )
  with check (
    exists (
      select 1 from public.invoices i
      where i.id = invoice_id and public.is_tenant_member(i.tenant_id)
    )
  );

-- Allow linking Facturación product row to the shared tenant
alter table public.niva_org_products drop constraint if exists niva_org_products_facturacion_tenant;
alter table public.niva_org_products
  add constraint niva_org_products_facturacion_tenant check (
    product <> 'facturacion' or tenant_id is not null
  );

comment on column public.tenants.afip_environment is
  'NivaFacturación: homologación (dev) o producción (prod) ARCA/AFIP';
