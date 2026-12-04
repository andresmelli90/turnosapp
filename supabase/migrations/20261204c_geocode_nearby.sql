-- Etapa 2: coordenadas + búsqueda por cercanía (Haversine, sin PostGIS).

alter table public.tenants
  add column if not exists lat double precision,
  add column if not exists lng double precision;

comment on column public.tenants.lat is 'Latitud WGS84 (autocomplete / geocode).';
comment on column public.tenants.lng is 'Longitud WGS84 (autocomplete / geocode).';

alter table public.tenants drop constraint if exists tenants_lat_range;
alter table public.tenants add constraint tenants_lat_range
  check (lat is null or (lat >= -90 and lat <= 90));

alter table public.tenants drop constraint if exists tenants_lng_range;
alter table public.tenants add constraint tenants_lng_range
  check (lng is null or (lng >= -180 and lng <= 180));

create index if not exists tenants_directory_geo_idx
  on public.tenants (listed_in_directory, subscription_status)
  where lat is not null and lng is not null;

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
    city,
    lat,
    lng
  from public.tenants
  where subscription_status = 'active'
    and listed_in_directory = true;

grant select on public.tenants_directory to anon, authenticated;

drop function if exists public.search_tenants_directory(text, text, text);
drop function if exists public.search_tenants_directory(text, text, text, double precision, double precision, double precision);

create or replace function public.search_tenants_directory(
  p_query text default null,
  p_province text default null,
  p_city text default null,
  p_lat double precision default null,
  p_lng double precision default null,
  p_radius_km double precision default null
)
returns table (
  id uuid,
  business_name text,
  slug text,
  phone text,
  logo_url text,
  address text,
  province text,
  city text,
  lat double precision,
  lng double precision,
  distance_km double precision
)
language sql
stable
security definer
set search_path = public
as $$
  with base as (
    select
      t.id,
      t.business_name,
      t.slug,
      t.phone,
      t.logo_url,
      t.address,
      t.province,
      t.city,
      t.lat,
      t.lng,
      case
        when p_lat is not null
          and p_lng is not null
          and t.lat is not null
          and t.lng is not null
        then (
          6371.0 * acos(
            least(
              1.0,
              greatest(
                -1.0,
                cos(radians(p_lat)) * cos(radians(t.lat))
                  * cos(radians(t.lng) - radians(p_lng))
                  + sin(radians(p_lat)) * sin(radians(t.lat))
              )
            )
          )
        )
        else null::double precision
      end as distance_km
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
  )
  select
    b.id,
    b.business_name,
    b.slug,
    b.phone,
    b.logo_url,
    b.address,
    b.province,
    b.city,
    b.lat,
    b.lng,
    b.distance_km
  from base b
  where
    p_lat is null
    or p_lng is null
    or (
      b.distance_km is not null
      and b.distance_km <= greatest(coalesce(p_radius_km, 25), 1)
    )
  order by
    case when b.distance_km is null then 1 else 0 end,
    b.distance_km asc nulls last,
    b.business_name asc
  limit 60;
$$;

grant execute on function public.search_tenants_directory(
  text, text, text, double precision, double precision, double precision
) to anon, authenticated;
