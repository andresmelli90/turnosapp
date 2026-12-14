-- NivaGastos: gastos recurrentes mensuales

alter table public.expenses
  add column if not exists recurring_id uuid,
  add column if not exists source text not null default 'manual'
    check (source in ('manual', 'recurring'));

create table if not exists public.expense_recurring (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants (id) on delete cascade,
  category_id uuid references public.expense_categories (id) on delete set null,
  amount numeric(14, 2) not null check (amount > 0),
  payment_method text not null default 'transfer'
    check (payment_method in ('cash', 'transfer', 'card', 'other')),
  vendor text,
  note text,
  day_of_month int not null check (day_of_month between 1 and 28),
  active boolean not null default true,
  next_run_on date not null,
  last_created_on date,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.expenses
  drop constraint if exists expenses_recurring_id_fkey;
alter table public.expenses
  add constraint expenses_recurring_id_fkey
  foreign key (recurring_id) references public.expense_recurring (id) on delete set null;

create unique index if not exists expenses_recurring_spent_uidx
  on public.expenses (recurring_id, spent_at)
  where recurring_id is not null;

create index if not exists expense_recurring_tenant_idx
  on public.expense_recurring (tenant_id, active, next_run_on);

alter table public.expense_recurring enable row level security;

drop policy if exists expense_recurring_tenant on public.expense_recurring;
create policy expense_recurring_tenant on public.expense_recurring
  for all using (public.is_tenant_member(tenant_id))
  with check (public.is_tenant_member(tenant_id));

comment on table public.expense_recurring is 'NivaGastos: plantillas mensuales de egreso';
comment on column public.expenses.source is 'manual | recurring';
comment on column public.expenses.recurring_id is 'Plantilla que generó el gasto (si source=recurring)';
