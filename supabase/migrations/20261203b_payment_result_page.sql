-- Página /pago: slug en get_appointment_status + slug reservado
alter table public.tenants drop constraint if exists tenants_slug_reserved;
alter table public.tenants add constraint tenants_slug_reserved
  check (slug not in ('login', 'admin', 'api', 'assets', 'cancel', 'analytics', 'staff', 'pago', 'confirmacion')) not valid;

create or replace function public.get_appointment_status(p_id uuid)
returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'id', a.id,
    'status', a.status,
    'payment_status', a.payment_status,
    'deposit_amount', a.deposit_amount,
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
    'booking_slug', t.slug
  )
  from public.appointments a
  join public.services sv on sv.id = a.service_id
  join public.stations st on st.id = a.station_id
  join public.tenants  t  on t.id  = a.tenant_id
  where a.id = p_id;
$$;

grant execute on function public.get_appointment_status(uuid) to anon, authenticated;
