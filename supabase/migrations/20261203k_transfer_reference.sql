-- =====================================================================
-- Turnero SaaS · Referencia opcional al informar transferencia (alias)
-- =====================================================================

alter table public.appointments
  add column if not exists transfer_reference text;

-- Límite razonable (nº de operación / referencia MP / últimos dígitos)
do $$
begin
  alter table public.appointments
    add constraint appointments_transfer_reference_len
    check (transfer_reference is null or char_length(transfer_reference) <= 80);
exception when duplicate_object then null;
end $$;

drop function if exists public.report_deposit_transfer(uuid);

create or replace function public.report_deposit_transfer(
  p_appointment_id uuid,
  p_transfer_reference text default null
) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_row public.appointments%rowtype;
  v_ref text := nullif(btrim(coalesce(p_transfer_reference, '')), '');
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

  if v_ref is not null and char_length(v_ref) > 80 then
    raise exception 'invalid_reference';
  end if;

  if v_row.transfer_reported_at is not null then
    return jsonb_build_object(
      'id', v_row.id,
      'transfer_reported_at', v_row.transfer_reported_at,
      'transfer_reference', v_row.transfer_reference,
      'already_reported', true
    );
  end if;

  update public.appointments
     set transfer_reported_at = now(),
         transfer_reference = v_ref,
         expires_at = greatest(coalesce(expires_at, now()), now()) + interval '48 hours'
   where id = p_appointment_id
  returning * into v_row;

  return jsonb_build_object(
    'id', v_row.id,
    'transfer_reported_at', v_row.transfer_reported_at,
    'transfer_reference', v_row.transfer_reference,
    'already_reported', false
  );
end;
$$;

grant execute on function public.report_deposit_transfer(uuid, text) to anon, authenticated;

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
    'transfer_reference', a.transfer_reference,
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
