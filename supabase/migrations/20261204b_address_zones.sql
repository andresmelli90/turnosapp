-- Etapa 1: dirección estructurada (provincia + ciudad + calle) para filtrar por zona.

alter table public.tenants
  add column if not exists province text,
  add column if not exists city text;

comment on column public.tenants.address is
  'Calle y número (texto libre). Provincia/ciudad van en province y city.';
comment on column public.tenants.province is
  'Provincia o CABA (lista fija en la app).';
comment on column public.tenants.city is
  'Ciudad, partido o localidad.';

drop view if exists public.tenants_directory;
create view public.tenants_directory as
  select
    id,
    business_name,
    slug,
    phone,
    logo_url,
    address,
    province,
    city
  from public.tenants
  where subscription_status = 'active'
    and listed_in_directory = true;

grant select on public.tenants_directory to anon, authenticated;

drop function if exists public.search_tenants_directory(text);

create or replace function public.search_tenants_directory(
  p_query text default null,
  p_province text default null,
  p_city text default null
)
returns table (
  id uuid,
  business_name text,
  slug text,
  phone text,
  logo_url text,
  address text,
  province text,
  city text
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
    t.address,
    t.province,
    t.city
  from public.tenants t
  where t.subscription_status = 'active'
    and t.listed_in_directory = true
    and (
      p_province is null
      or length(trim(p_province)) = 0
      or t.province = trim(p_province)
    )
    and (
      p_city is null
      or length(trim(p_city)) = 0
      or t.city ilike '%' || trim(p_city) || '%'
    )
    and (
      p_query is null
      or length(trim(p_query)) = 0
      or t.business_name ilike '%' || trim(p_query) || '%'
      or coalesce(t.address, '') ilike '%' || trim(p_query) || '%'
      or coalesce(t.city, '') ilike '%' || trim(p_query) || '%'
      or coalesce(t.province, '') ilike '%' || trim(p_query) || '%'
    )
  order by t.business_name asc
  limit 60;
$$;

grant execute on function public.search_tenants_directory(text, text, text) to anon, authenticated;
