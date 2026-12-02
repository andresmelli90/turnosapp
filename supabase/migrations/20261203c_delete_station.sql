-- Eliminar puesto: borrar turnos o reasignarlos a otro puesto
create or replace function public.delete_station(
  p_station_id uuid,
  p_confirm_delete_appointments boolean default false,
  p_reassign_to_station_id uuid default null
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_tenant_id uuid;
  v_name text;
  v_station_count int;
  v_appt_count int;
  v_target_tenant uuid;
  v_overlap_count int;
  v_moved int := 0;
  v_deleted int := 0;
begin
  select tenant_id, name into v_tenant_id, v_name
  from public.stations
  where id = p_station_id;

  if v_tenant_id is null then
    return jsonb_build_object('ok', false, 'error', 'not_found');
  end if;

  if not public.is_tenant_member(v_tenant_id) then
    raise exception 'forbidden';
  end if;

  select count(*)::int into v_station_count
  from public.stations
  where tenant_id = v_tenant_id;

  if v_station_count <= 1 then
    return jsonb_build_object('ok', false, 'error', 'last_station');
  end if;

  select count(*)::int into v_appt_count
  from public.appointments
  where station_id = p_station_id;

  -- Sin turnos: eliminar directo
  if v_appt_count = 0 then
    delete from public.stations where id = p_station_id;
    return jsonb_build_object(
      'ok', true,
      'deleted_appointments', 0,
      'reassigned_appointments', 0,
      'station_name', v_name
    );
  end if;

  -- Reasignar a otro puesto
  if p_reassign_to_station_id is not null then
    if p_reassign_to_station_id = p_station_id then
      return jsonb_build_object('ok', false, 'error', 'same_station');
    end if;

    select tenant_id into v_target_tenant
    from public.stations
    where id = p_reassign_to_station_id;

    if v_target_tenant is null or v_target_tenant <> v_tenant_id then
      return jsonb_build_object('ok', false, 'error', 'invalid_target');
    end if;

    -- Choques de horario en el destino (turnos no cancelados)
    select count(*)::int into v_overlap_count
    from public.appointments a
    where a.station_id = p_station_id
      and a.status <> 'cancelled'
      and exists (
        select 1
        from public.appointments b
        where b.station_id = p_reassign_to_station_id
          and b.status <> 'cancelled'
          and b.date = a.date
          and a.start_time < b.end_time
          and a.end_time > b.start_time
      );

    if v_overlap_count > 0 then
      return jsonb_build_object(
        'ok', false,
        'error', 'overlaps',
        'overlap_count', v_overlap_count,
        'appointment_count', v_appt_count,
        'station_name', v_name
      );
    end if;

    update public.appointments
       set station_id = p_reassign_to_station_id
     where station_id = p_station_id;

    get diagnostics v_moved = row_count;

    delete from public.stations where id = p_station_id;

    return jsonb_build_object(
      'ok', true,
      'deleted_appointments', 0,
      'reassigned_appointments', v_moved,
      'station_name', v_name
    );
  end if;

  -- Borrar turnos + puesto (requiere confirmación)
  if not p_confirm_delete_appointments then
    return jsonb_build_object(
      'ok', false,
      'error', 'has_appointments',
      'appointment_count', v_appt_count,
      'station_name', v_name
    );
  end if;

  delete from public.appointments where station_id = p_station_id;
  get diagnostics v_deleted = row_count;

  delete from public.stations where id = p_station_id;

  return jsonb_build_object(
    'ok', true,
    'deleted_appointments', v_deleted,
    'reassigned_appointments', 0,
    'station_name', v_name
  );
end;
$$;

revoke all on function public.delete_station(uuid, boolean, uuid) from public;
grant execute on function public.delete_station(uuid, boolean, uuid) to authenticated;

-- Compat: overload anterior (2 args) por si quedó referenciada
drop function if exists public.delete_station(uuid, boolean);
