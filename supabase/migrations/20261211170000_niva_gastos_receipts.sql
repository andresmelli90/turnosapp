-- NivaGastos: adjunto de ticket/comprobante

alter table public.expenses
  add column if not exists receipt_path text;

comment on column public.expenses.receipt_path is
  'Path en bucket expense-receipts: {tenant_id}/{expense_id}/archivo';

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'expense-receipts',
  'expense-receipts',
  false,
  5242880,
  array['image/jpeg', 'image/png', 'image/webp', 'image/heic', 'application/pdf']
)
on conflict (id) do update set
  file_size_limit = excluded.file_size_limit,
  allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists expense_receipts_select on storage.objects;
create policy expense_receipts_select on storage.objects
  for select to authenticated
  using (
    bucket_id = 'expense-receipts'
    and public.is_tenant_member((string_to_array(name, '/'))[1]::uuid)
  );

drop policy if exists expense_receipts_insert on storage.objects;
create policy expense_receipts_insert on storage.objects
  for insert to authenticated
  with check (
    bucket_id = 'expense-receipts'
    and public.is_tenant_member((string_to_array(name, '/'))[1]::uuid)
  );

drop policy if exists expense_receipts_update on storage.objects;
create policy expense_receipts_update on storage.objects
  for update to authenticated
  using (
    bucket_id = 'expense-receipts'
    and public.is_tenant_member((string_to_array(name, '/'))[1]::uuid)
  )
  with check (
    bucket_id = 'expense-receipts'
    and public.is_tenant_member((string_to_array(name, '/'))[1]::uuid)
  );

drop policy if exists expense_receipts_delete on storage.objects;
create policy expense_receipts_delete on storage.objects
  for delete to authenticated
  using (
    bucket_id = 'expense-receipts'
    and public.is_tenant_member((string_to_array(name, '/'))[1]::uuid)
  );
