-- =====================================================================
-- Turnero SaaS · Mercado Pago OAuth por comercio
-- Tokens sensibles fuera de tenants (solo service role).
-- =====================================================================

alter table public.tenants
  add column if not exists mp_collector_id text,
  add column if not exists mp_nickname text,
  add column if not exists mp_connected_at timestamptz;

create table if not exists public.tenant_mp_secrets (
  tenant_id uuid primary key references public.tenants(id) on delete cascade,
  access_token text not null,
  refresh_token text not null,
  token_expires_at timestamptz,
  updated_at timestamptz not null default now()
);

alter table public.tenant_mp_secrets enable row level security;
-- Sin policies: anon/authenticated no leen ni escriben. Service role bypasea RLS.

create table if not exists public.mp_oauth_states (
  state text primary key,
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  code_verifier text not null,
  expires_at timestamptz not null,
  created_at timestamptz not null default now()
);

alter table public.mp_oauth_states enable row level security;

create index if not exists idx_mp_oauth_states_expires on public.mp_oauth_states (expires_at);
