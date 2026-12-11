-- Cache de Ticket de Acceso WSAA por tenant (evita re-login en cada factura)
alter table public.afip_credentials
  add column if not exists ta_token text,
  add column if not exists ta_sign text,
  add column if not exists ta_expires_at timestamptz;
