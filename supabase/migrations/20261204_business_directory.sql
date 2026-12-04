-- Directorio público de comercios (opt-in).

alter table public.tenants
  add column if not exists listed_in_directory boolean not null default false;

comment on column public.tenants.listed_in_directory is
  'Si true, el comercio aparece en /negocios para que cualquiera lo busque y reserve.';

-- Reservar slugs de rutas públicas nuevas / ya usadas
alter table public.tenants drop constraint if exists tenants_slug_reserved;
alter table public.tenants add constraint tenants_slug_reserved
  check (slug not in (
    'login', 'admin', 'api', 'assets', 'cancel', 'analytics', 'staff',
    'pago', 'confirmacion', 'gestionar', 'negocios'
  ));

-- Vista mínima para búsqueda anónima (solo listados + activos)
drop view if exists public.tenants_directory;
create view public.tenants_directory as
  select
    id,
    business_name,
    slug,
    phone,
    logo_url,
    address
  from public.tenants
  where subscription_status = 'active'
    and listed_in_directory = true;

grant select on public.tenants_directory to anon, authenticated;

-- Búsqueda por nombre o dirección (ilike). Vacío = listado reciente limitado.
create or replace function public.search_tenants_directory(p_query text default null)
returns table (
  id uuid,
  business_name text,
  slug text,
  phone text,
  logo_url text,
  address text
)
language sql
stable
security definer
set search_path = public
as $$
  select
    t.id,
    t.business_name,
    t.slug,
    t.phone,
    t.logo_url,
    t.address
  from public.tenants t
  where t.subscription_status = 'active'
    and t.listed_in_directory = true
    and (
      p_query is null
      or length(trim(p_query)) = 0
      or t.business_name ilike '%' || trim(p_query) || '%'
      or coalesce(t.address, '') ilike '%' || trim(p_query) || '%'
    )
  order by t.business_name asc
  limit 60;
$$;

grant execute on function public.search_tenants_directory(text) to anon, authenticated;
