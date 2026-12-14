-- NivaGastos: egresos del local sobre tenants compartidos

create table if not exists public.expense_categories (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants (id) on delete cascade,
  name text not null,
  sort_order int not null default 0,
  created_at timestamptz not null default now(),
  unique (tenant_id, name)
);

create table if not exists public.expenses (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants (id) on delete cascade,
  category_id uuid references public.expense_categories (id) on delete set null,
  amount numeric(14, 2) not null check (amount > 0),
  spent_at date not null default (timezone('America/Argentina/Buenos_Aires', now()))::date,
  payment_method text not null default 'cash'
    check (payment_method in ('cash', 'transfer', 'card', 'other')),
  vendor text,
  note text,
  created_by uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists expense_categories_tenant_idx
  on public.expense_categories (tenant_id, sort_order);

create index if not exists expenses_tenant_spent_idx
  on public.expenses (tenant_id, spent_at desc);

create index if not exists expenses_tenant_category_idx
  on public.expenses (tenant_id, category_id);

alter table public.expense_categories enable row level security;
alter table public.expenses enable row level security;

drop policy if exists expense_categories_tenant on public.expense_categories;
create policy expense_categories_tenant on public.expense_categories
  for all using (public.is_tenant_member(tenant_id))
  with check (public.is_tenant_member(tenant_id));

drop policy if exists expenses_tenant on public.expenses;
create policy expenses_tenant on public.expenses
  for all using (public.is_tenant_member(tenant_id))
  with check (public.is_tenant_member(tenant_id));

-- Categorías por defecto al crear un tenant nuevo
create or replace function public.seed_default_expense_categories()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  insert into public.expense_categories (tenant_id, name, sort_order)
  values
    (new.id, 'Alquiler', 10),
    (new.id, 'Servicios', 20),
    (new.id, 'Insumos', 30),
    (new.id, 'Sueldos', 40),
    (new.id, 'Impuestos', 50),
    (new.id, 'Marketing', 60),
    (new.id, 'Otros', 100)
  on conflict (tenant_id, name) do nothing;
  return new;
end;
$$;

drop trigger if exists tenants_seed_expense_categories on public.tenants;
create trigger tenants_seed_expense_categories
  after insert on public.tenants
  for each row
  execute function public.seed_default_expense_categories();

-- Backfill para tenants ya existentes
insert into public.expense_categories (tenant_id, name, sort_order)
select t.id, c.name, c.sort_order
from public.tenants t
cross join (
  values
    ('Alquiler', 10),
    ('Servicios', 20),
    ('Insumos', 30),
    ('Sueldos', 40),
    ('Impuestos', 50),
    ('Marketing', 60),
    ('Otros', 100)
) as c(name, sort_order)
on conflict (tenant_id, name) do nothing;

comment on table public.expense_categories is 'NivaGastos: categorías de egreso por tenant';
comment on table public.expenses is 'NivaGastos: gastos / egresos del local';
