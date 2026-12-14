-- NivaGastos: tope mensual por categoría (se reutiliza cada mes)

create table if not exists public.expense_budgets (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants (id) on delete cascade,
  category_id uuid not null references public.expense_categories (id) on delete cascade,
  monthly_limit numeric(14, 2) not null check (monthly_limit > 0),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (tenant_id, category_id)
);

create index if not exists expense_budgets_tenant_idx
  on public.expense_budgets (tenant_id);

alter table public.expense_budgets enable row level security;

drop policy if exists expense_budgets_tenant on public.expense_budgets;
create policy expense_budgets_tenant on public.expense_budgets
  for all using (public.is_tenant_member(tenant_id))
  with check (public.is_tenant_member(tenant_id));

comment on table public.expense_budgets is
  'NivaGastos: presupuesto mensual recurrente por categoría';
