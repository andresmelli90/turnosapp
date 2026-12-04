-- Necesario para que Realtime envíe el registro OLD completo en UPDATE
-- (así detectamos cancelación / reprogramación hecha por el cliente).
alter table public.appointments replica identity full;
