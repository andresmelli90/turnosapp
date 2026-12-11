-- =====================================================================
-- Niva shared org bridge (POS businesses + Turnos tenants)
-- Phase 1: optional link; products keep their own tenant tables.
-- =====================================================================

create table if not exists public.niva_orgs (
  id uuid primary key default gen_random_uuid(),
  display_name text not null,
  created_at timestamptz not null default now(),
  constraint niva_orgs_display_name_not_blank check (length(trim(display_name)) > 0)
);

create table if not exists public.niva_org_products (
  org_id uuid not null references public.niva_orgs (id) on delete cascade,
  product text not null check (product in ('pos', 'turnos', 'facturacion')),
  enabled boolean not null default true,
  business_id uuid references public.businesses (id) on delete set null,
  tenant_id uuid references public.tenants (id) on delete set null,
  created_at timestamptz not null default now(),
  primary key (org_id, product),
  constraint niva_org_products_pos_business check (
    product <> 'pos' or business_id is not null
  ),
  constraint niva_org_products_turnos_tenant check (
    product <> 'turnos' or tenant_id is not null
  )
);

create index if not exists niva_org_products_business_id_idx
  on public.niva_org_products (business_id)
  where business_id is not null;

create index if not exists niva_org_products_tenant_id_idx
  on public.niva_org_products (tenant_id)
  where tenant_id is not null;

alter table public.niva_orgs enable row level security;
alter table public.niva_org_products enable row level security;

drop policy if exists niva_orgs_deny_all on public.niva_orgs;
create policy niva_orgs_deny_all on public.niva_orgs
  for all using (false) with check (false);

drop policy if exists niva_org_products_deny_all on public.niva_org_products;
create policy niva_org_products_deny_all on public.niva_org_products
  for all using (false) with check (false);

comment on table public.niva_orgs is
  'Shared Niva commerce identity. Links POS businesses and Turnos tenants without merging them.';
