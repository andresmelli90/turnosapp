-- Reprogramar turno (admin): cambia fecha / hora / puesto manteniendo servicio y cliente.

create or replace function public.reschedule_appointment(
  p_appointment_id uuid,
  p_station_id uuid,
  p_date date,
  p_start_time time
) returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_app      public.appointments%rowtype;
  v_station  public.stations%rowtype;
  v_tenant   public.tenants%rowtype;
  v_service  public.services%rowtype;
  v_now      timestamp;
  v_end      time;
  v_dow      int;
begin
  select * into v_app
    from public.appointments
   where id = p_appointment_id;

  if not found then
    raise exception 'appointment_not_found';
  end if;

  if v_app.status = 'cancelled' then
    raise exception 'appointment_cancelled';
  end if;

  if not public.is_tenant_member(v_app.tenant_id) then
    raise exception 'forbidden';
  end if;

  select * into v_tenant from public.tenants where id = v_app.tenant_id;

  select * into v_station
    from public.stations
   where id = p_station_id
     and tenant_id = v_app.tenant_id
     and is_active;
  if not found then
    raise exception 'station_not_found';
  end if;

  select * into v_service
    from public.services
   where id = v_app.service_id
     and tenant_id = v_app.tenant_id;
  if not found then
    raise exception 'service_not_found';
  end if;

  v_now := now() at time zone v_tenant.timezone;
  if p_date < v_now::date then
    raise exception 'date_in_past';
  end if;
  if p_date = v_now::date and (p_date + p_start_time) < v_now then
    raise exception 'slot_in_past';
  end if;

  v_end := p_start_time + make_interval(mins => greatest(coalesce(v_service.duration_minutes, 30), 5));
  if v_end <= p_start_time then
    raise exception 'outside_schedule';
  end if;

  v_dow := extract(dow from p_date)::int;

  if not exists (
    select 1
      from public.schedules sc
     where sc.tenant_id = v_app.tenant_id
       and sc.day_of_week = v_dow
       and sc.start_time <= p_start_time
       and sc.end_time >= v_end
       and (
         sc.station_id = p_station_id
         or (
           sc.station_id is null
           and not exists (
             select 1
               from public.schedules own
              where own.station_id = p_station_id
           )
         )
       )
  ) then
    raise exception 'outside_schedule';
  end if;

  -- Liberar señas vencidas antes de chequear solapamiento.
  update public.appointments
     set status = 'cancelled'
   where tenant_id = v_app.tenant_id
     and status = 'pending_payment'
     and expires_at is not null
     and expires_at <= now()
     and transfer_reported_at is null;

  -- Si no cambió nada, devolver el turno tal cual.
  if v_app.station_id = p_station_id
     and v_app.date = p_date
     and v_app.start_time = p_start_time then
    return jsonb_build_object(
      'id', v_app.id,
      'station_id', v_app.station_id,
      'service_id', v_app.service_id,
      'date', v_app.date,
      'start_time', v_app.start_time,
      'end_time', v_app.end_time,
      'status', v_app.status,
      'payment_status', v_app.payment_status,
      'unchanged', true
    );
  end if;

  begin
    update public.appointments
       set station_id = p_station_id,
           date = p_date,
           start_time = p_start_time,
           end_time = v_end,
           reminder_sent = false,
           email_reminder_sent_at = null
     where id = v_app.id;
  exception
    when exclusion_violation then
      raise exception 'slot_taken';
  end;

  return jsonb_build_object(
    'id', v_app.id,
    'station_id', p_station_id,
    'service_id', v_app.service_id,
    'date', p_date,
    'start_time', p_start_time,
    'end_time', v_end,
    'status', v_app.status,
    'payment_status', v_app.payment_status,
    'reminder_sent', false,
    'email_reminder_sent_at', null,
    'unchanged', false
  );
end;
$$;

grant execute on function public.reschedule_appointment(uuid, uuid, date, time) to authenticated;
