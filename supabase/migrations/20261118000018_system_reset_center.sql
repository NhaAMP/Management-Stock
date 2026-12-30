-- Migration 18: System Reset Center, Automatic Backups, Restore & Immutable Audit Log
-- Access: Admin only (public.is_admin())

-- =====================================================================
-- 1. BACKUP & AUDIT LOG TABLES (kept separate, never cleared by reset)
-- =====================================================================
create table if not exists public.system_backups (
  id           uuid primary key default gen_random_uuid(),
  label        text not null,
  reset_option text not null default 'manual'
               check (reset_option in ('manual', 'option_a', 'option_b', 'option_c')),
  created_by   uuid not null default auth.uid() references public.profiles (id),
  created_at   timestamptz not null default now(),
  checksum     text not null,
  row_counts   jsonb not null,
  payload      jsonb not null
);

revoke all on public.system_backups from anon, authenticated;
grant select on public.system_backups to authenticated;
alter table public.system_backups enable row level security;

drop policy if exists system_backups_select on public.system_backups;
create policy system_backups_select on public.system_backups
  for select to authenticated
  using ((select public.is_admin()));

create table if not exists public.system_reset_audit_logs (
  id           uuid primary key default gen_random_uuid(),
  action       text not null check (action in ('backup', 'option_a', 'option_b', 'option_c', 'restore')),
  performed_by uuid not null default auth.uid() references public.profiles (id),
  performed_at timestamptz not null default now(),
  backup_id    uuid references public.system_backups (id),
  summary      jsonb not null
);

revoke all on public.system_reset_audit_logs from anon, authenticated;
grant select on public.system_reset_audit_logs to authenticated;
alter table public.system_reset_audit_logs enable row level security;

drop policy if exists system_reset_audit_logs_select on public.system_reset_audit_logs;
create policy system_reset_audit_logs_select on public.system_reset_audit_logs
  for select to authenticated
  using ((select public.is_admin()));

create or replace function public.block_audit_modification()
returns trigger language plpgsql set search_path = '' as $$
begin
  raise exception 'IMMUTABLE_RECORD: % on % is not allowed', tg_op, tg_table_name;
end $$;

drop trigger if exists system_reset_audit_immutable on public.system_reset_audit_logs;
create trigger system_reset_audit_immutable
  before update or delete on public.system_reset_audit_logs
  for each row execute function public.block_audit_modification();

-- =====================================================================
-- 2. ALLOW TRANSACTION-LOCAL RESET/RESTORE IN TRIGGER GUARDS
-- =====================================================================
create or replace function public.guard_stock_level_update()
returns trigger language plpgsql set search_path = '' as $$
begin
  if current_setting('app.system_reset', true) = 'on' then
    return new;
  end if;
  if pg_trigger_depth() < 2 then
    raise exception 'DIRECT_STOCK_EDIT: stock changes only through stock movements';
  end if;
  return new;
end $$;

create or replace function public.block_modification()
returns trigger language plpgsql set search_path = '' as $$
begin
  if current_setting('app.system_reset', true) = 'on' then
    return case when tg_op = 'DELETE' then old else new end;
  end if;
  raise exception 'IMMUTABLE_RECORD: % on % is not allowed', tg_op, tg_table_name;
end $$;

create or replace function public.apply_stock_movement()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  v_balance integer;
begin
  if current_setting('app.system_reset', true) = 'on' then
    return new;
  end if;

  update public.stock_levels
     set quantity_on_hand = quantity_on_hand + new.quantity_change,
         updated_at = now()
   where product_id = new.product_id
     and quantity_on_hand + new.quantity_change >= 0
  returning quantity_on_hand into v_balance;

  if not found then
    raise exception 'INSUFFICIENT_STOCK: product % cannot go below zero', new.product_id;
  end if;

  new.balance_after := v_balance;
  return new;
end $$;

-- =====================================================================
-- 3. INTERNAL HELPER: SNAPSHOT ALL DATA INTO system_backups
-- =====================================================================
create or replace function public._create_system_backup_internal(
  p_label        text,
  p_reset_option text
) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  v_payload   jsonb;
  v_counts    jsonb;
  v_checksum  text;
  v_backup_id uuid;
begin
  v_payload := jsonb_build_object(
    'categories',          coalesce((select jsonb_agg(t) from public.categories t), '[]'::jsonb),
    'brands',              coalesce((select jsonb_agg(t) from public.brands t), '[]'::jsonb),
    'products',            coalesce((select jsonb_agg(t) from public.products t), '[]'::jsonb),
    'stock_levels',        coalesce((select jsonb_agg(t) from public.stock_levels t), '[]'::jsonb),
    'product_costs',       coalesce((select jsonb_agg(t) from public.product_costs t), '[]'::jsonb),
    'customers',           coalesce((select jsonb_agg(t) from public.customers t), '[]'::jsonb),
    'suppliers',           coalesce((select jsonb_agg(t) from public.suppliers t), '[]'::jsonb),
    'purchases',           coalesce((select jsonb_agg(t) from public.purchases t), '[]'::jsonb),
    'purchase_items',      coalesce((select jsonb_agg(t) from public.purchase_items t), '[]'::jsonb),
    'sales',               coalesce((select jsonb_agg(t) from public.sales t), '[]'::jsonb),
    'sale_items',          coalesce((select jsonb_agg(t) from public.sale_items t), '[]'::jsonb),
    'sale_item_costs',     coalesce((select jsonb_agg(t) from public.sale_item_costs t), '[]'::jsonb),
    'serial_numbers',      coalesce((select jsonb_agg(t) from public.serial_numbers t), '[]'::jsonb),
    'payments',            coalesce((select jsonb_agg(t) from public.payments t), '[]'::jsonb),
    'sale_returns',        coalesce((select jsonb_agg(t) from public.sale_returns t), '[]'::jsonb),
    'sale_return_items',   coalesce((select jsonb_agg(t) from public.sale_return_items t), '[]'::jsonb),
    'stock_out_requests',  coalesce((select jsonb_agg(t) from public.stock_out_requests t), '[]'::jsonb),
    'stock_movements',     coalesce((select jsonb_agg(t) from public.stock_movements t), '[]'::jsonb),
    'income_entries',      coalesce((select jsonb_agg(t) from public.income_entries t), '[]'::jsonb),
    'expense_entries',     coalesce((select jsonb_agg(t) from public.expense_entries t), '[]'::jsonb),
    'shifts',              coalesce((select jsonb_agg(t) from public.shifts t), '[]'::jsonb),
    'document_counters',   coalesce((select jsonb_agg(t) from public.document_counters t), '[]'::jsonb),
    'product_import_logs', coalesce((select jsonb_agg(t) from public.product_import_logs t), '[]'::jsonb)
  );

  v_counts := jsonb_build_object(
    'products',        jsonb_array_length(v_payload->'products'),
    'categories',      jsonb_array_length(v_payload->'categories'),
    'brands',          jsonb_array_length(v_payload->'brands'),
    'customers',       jsonb_array_length(v_payload->'customers'),
    'suppliers',       jsonb_array_length(v_payload->'suppliers'),
    'sales',           jsonb_array_length(v_payload->'sales'),
    'purchases',       jsonb_array_length(v_payload->'purchases'),
    'stock_movements', jsonb_array_length(v_payload->'stock_movements'),
    'income_entries',  jsonb_array_length(v_payload->'income_entries'),
    'expense_entries', jsonb_array_length(v_payload->'expense_entries')
  );

  v_checksum := encode(sha256(convert_to(v_payload::text, 'UTF8')), 'hex');

  insert into public.system_backups (label, reset_option, created_by, checksum, row_counts, payload)
  values (p_label, p_reset_option, auth.uid(), v_checksum, v_counts, v_payload)
  returning id into v_backup_id;

  return v_backup_id;
end $$;

revoke all on function public._create_system_backup_internal(text, text) from public, anon, authenticated;

-- =====================================================================
-- 4. RPC: CREATE MANUAL BACKUP, LIST, DOWNLOAD
-- =====================================================================
create or replace function public.create_system_backup(
  p_label text default 'Manual backup'
) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_id uuid;
begin
  if not public.is_admin() then
    raise exception 'NO_PERMISSION: only admins can manage system backups';
  end if;

  v_id := public._create_system_backup_internal(coalesce(nullif(btrim(p_label), ''), 'Manual backup'), 'manual');

  insert into public.system_reset_audit_logs (action, performed_by, backup_id, summary)
  select 'backup', auth.uid(), id, row_counts
    from public.system_backups where id = v_id;

  return jsonb_build_object('id', v_id);
end $$;

create or replace function public.list_system_backups()
returns table (
  id           uuid,
  label        text,
  reset_option text,
  created_by   text,
  created_at   timestamptz,
  checksum     text,
  row_counts   jsonb
)
language plpgsql security definer set search_path = '' as $$
begin
  if not public.is_admin() then
    raise exception 'NO_PERMISSION: only admins can view system backups';
  end if;

  return query
  select
    b.id,
    b.label,
    b.reset_option,
    public.profile_display_name(b.created_by) as created_by,
    b.created_at,
    b.checksum,
    b.row_counts
  from public.system_backups b
  order by b.created_at desc
  limit 30;
end $$;

create or replace function public.download_system_backup(p_backup_id uuid)
returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_b        public.system_backups%rowtype;
  v_computed text;
begin
  if not public.is_admin() then
    raise exception 'NO_PERMISSION: only admins can download backups';
  end if;

  select * into v_b from public.system_backups where id = p_backup_id;
  if not found then
    raise exception 'NOT_FOUND: backup not found';
  end if;

  v_computed := encode(sha256(convert_to(v_b.payload::text, 'UTF8')), 'hex');
  if v_computed <> v_b.checksum then
    raise exception 'BACKUP_CORRUPTED: backup checksum verification failed';
  end if;

  return jsonb_build_object(
    'id', v_b.id,
    'label', v_b.label,
    'reset_option', v_b.reset_option,
    'created_at', v_b.created_at,
    'checksum', v_b.checksum,
    'row_counts', v_b.row_counts,
    'payload', v_b.payload
  );
end $$;

-- =====================================================================
-- 5. RPC: EXECUTE SYSTEM RESET (ATOMIC TRANSACTION + AUTO-BACKUP + AUDIT)
-- =====================================================================
create or replace function public.execute_system_reset(
  p_option  text,
  p_confirm text
) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_backup_id uuid;
  v_summary   jsonb;
  c_sales     integer := 0;
  c_purchases integer := 0;
  c_movements integer := 0;
  c_income    integer := 0;
  c_expense   integer := 0;
  c_products  integer := 0;
  c_cats      integer := 0;
  c_brands    integer := 0;
  c_custs     integer := 0;
  c_supps     integer := 0;
begin
  if not public.is_admin() then
    raise exception 'NO_PERMISSION: only admins can perform a system reset';
  end if;
  if p_option not in ('option_a', 'option_b', 'option_c') then
    raise exception 'INVALID_REQUEST: invalid reset option';
  end if;
  if coalesce(p_confirm, '') <> 'RESET' then
    raise exception 'CONFIRMATION_REQUIRED: type RESET to confirm';
  end if;

  -- 1. Automatic full backup before every reset
  v_backup_id := public._create_system_backup_internal(
    'Auto-backup before ' || upper(replace(p_option, '_', ' ')),
    p_option
  );

  -- 2. Enable transaction-local bypass for immutable/stock guards
  perform set_config('app.system_reset', 'on', true);

  -- 3. Delete transaction & movement tables in dependency order (Options A, B, C)
  delete from public.sale_return_items where true;
  delete from public.sale_returns where true;
  delete from public.sale_item_costs where true;
  delete from public.income_entries where true;   get diagnostics c_income = row_count;
  delete from public.expense_entries where true;  get diagnostics c_expense = row_count;
  delete from public.payments where true;
  delete from public.stock_out_requests where true;
  delete from public.stock_movements where true;  get diagnostics c_movements = row_count;
  delete from public.serial_numbers where true;
  delete from public.sale_items where true;
  delete from public.sales where true;            get diagnostics c_sales = row_count;
  delete from public.purchase_items where true;
  delete from public.purchases where true;        get diagnostics c_purchases = row_count;
  delete from public.shifts where true;
  delete from public.document_counters where true;

  -- 4. Option B: Reset all product stock quantities & costs to zero
  if p_option = 'option_b' then
    update public.stock_levels
       set quantity_on_hand = 0,
           updated_at = now()
     where true;
    update public.product_costs
       set avg_cost_usd = 0,
           last_cost_usd = 0,
           updated_at = now()
     where true;
  end if;

  -- 5. Option C: Full system reset (clear catalog & parties, keep admin/users/settings)
  if p_option = 'option_c' then
    delete from public.product_import_logs where true;
    delete from public.stock_levels where true;
    delete from public.product_costs where true;
    delete from public.products where true;   get diagnostics c_products = row_count;
    delete from public.categories where true; get diagnostics c_cats = row_count;
    delete from public.brands where true;     get diagnostics c_brands = row_count;
    delete from public.customers where true;  get diagnostics c_custs = row_count;
    delete from public.suppliers where true;  get diagnostics c_supps = row_count;
  end if;

  v_summary := jsonb_build_object(
    'sales_deleted',     c_sales,
    'purchases_deleted', c_purchases,
    'movements_deleted', c_movements,
    'income_deleted',    c_income,
    'expense_deleted',   c_expense,
    'products_deleted',  c_products,
    'categories_deleted',c_cats,
    'brands_deleted',    c_brands,
    'customers_deleted', c_custs,
    'suppliers_deleted', c_supps
  );

  -- 6. Record immutable audit log
  insert into public.system_reset_audit_logs (action, performed_by, backup_id, summary)
  values (p_option, auth.uid(), v_backup_id, v_summary);

  return jsonb_build_object(
    'ok', true,
    'option', p_option,
    'backup_id', v_backup_id,
    'summary', v_summary
  );
end $$;

-- =====================================================================
-- 6. RPC: RESTORE SYSTEM BACKUP (CHECKSUM VERIFIED + ATOMIC TRANSACTION)
-- =====================================================================
create or replace function public.restore_system_backup(
  p_backup_id uuid,
  p_confirm   text
) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_b        public.system_backups%rowtype;
  v_computed text;
  v_p        jsonb;
begin
  if not public.is_admin() then
    raise exception 'NO_PERMISSION: only admins can restore system backups';
  end if;
  if coalesce(p_confirm, '') <> 'RESTORE' then
    raise exception 'CONFIRMATION_REQUIRED: type RESTORE to confirm';
  end if;

  select * into v_b from public.system_backups where id = p_backup_id;
  if not found then
    raise exception 'NOT_FOUND: backup not found';
  end if;

  v_p := v_b.payload;
  v_computed := encode(sha256(convert_to(v_p::text, 'UTF8')), 'hex');
  if v_computed <> v_b.checksum then
    raise exception 'BACKUP_CORRUPTED: backup checksum verification failed';
  end if;

  perform set_config('app.system_reset', 'on', true);

  -- Clear current operational & catalog tables in dependency order
  delete from public.sale_return_items where true;
  delete from public.sale_returns where true;
  delete from public.sale_item_costs where true;
  delete from public.income_entries where true;
  delete from public.expense_entries where true;
  delete from public.payments where true;
  delete from public.stock_out_requests where true;
  delete from public.stock_movements where true;
  delete from public.serial_numbers where true;
  delete from public.sale_items where true;
  delete from public.sales where true;
  delete from public.purchase_items where true;
  delete from public.purchases where true;
  delete from public.shifts where true;
  delete from public.document_counters where true;
  delete from public.product_import_logs where true;
  delete from public.stock_levels where true;
  delete from public.product_costs where true;
  delete from public.products where true;
  delete from public.categories where true;
  delete from public.brands where true;
  delete from public.customers where true;
  delete from public.suppliers where true;

  -- Restore in dependency order
  insert into public.categories
    select * from jsonb_populate_recordset(null::public.categories, v_p->'categories');
  insert into public.brands
    select * from jsonb_populate_recordset(null::public.brands, v_p->'brands');
  insert into public.products
    select * from jsonb_populate_recordset(null::public.products, v_p->'products');
  insert into public.stock_levels
    select * from jsonb_populate_recordset(null::public.stock_levels, v_p->'stock_levels')
    on conflict (product_id) do update set
      quantity_on_hand = excluded.quantity_on_hand,
      updated_at = excluded.updated_at;
  insert into public.product_costs
    select * from jsonb_populate_recordset(null::public.product_costs, v_p->'product_costs')
    on conflict (product_id) do update set
      avg_cost_usd = excluded.avg_cost_usd,
      last_cost_usd = excluded.last_cost_usd,
      updated_at = excluded.updated_at;
  insert into public.customers
    select * from jsonb_populate_recordset(null::public.customers, v_p->'customers');
  insert into public.suppliers
    select * from jsonb_populate_recordset(null::public.suppliers, v_p->'suppliers');
  insert into public.purchases
    select * from jsonb_populate_recordset(null::public.purchases, v_p->'purchases');
  insert into public.purchase_items
    select * from jsonb_populate_recordset(null::public.purchase_items, v_p->'purchase_items');
  insert into public.sales
    select * from jsonb_populate_recordset(null::public.sales, v_p->'sales');
  insert into public.sale_items
    select * from jsonb_populate_recordset(null::public.sale_items, v_p->'sale_items');
  insert into public.sale_item_costs
    select * from jsonb_populate_recordset(null::public.sale_item_costs, v_p->'sale_item_costs');
  insert into public.serial_numbers
    select * from jsonb_populate_recordset(null::public.serial_numbers, v_p->'serial_numbers');
  insert into public.payments
    select * from jsonb_populate_recordset(null::public.payments, v_p->'payments');
  insert into public.sale_returns
    select * from jsonb_populate_recordset(null::public.sale_returns, v_p->'sale_returns');
  insert into public.sale_return_items
    select * from jsonb_populate_recordset(null::public.sale_return_items, v_p->'sale_return_items');
  insert into public.stock_out_requests
    select * from jsonb_populate_recordset(null::public.stock_out_requests, v_p->'stock_out_requests');
  insert into public.stock_movements
    select * from jsonb_populate_recordset(null::public.stock_movements, v_p->'stock_movements');
  insert into public.income_entries
    select * from jsonb_populate_recordset(null::public.income_entries, v_p->'income_entries');
  insert into public.expense_entries
    select * from jsonb_populate_recordset(null::public.expense_entries, v_p->'expense_entries');
  insert into public.shifts
    select * from jsonb_populate_recordset(null::public.shifts, v_p->'shifts');
  insert into public.document_counters
    select * from jsonb_populate_recordset(null::public.document_counters, v_p->'document_counters');
  insert into public.product_import_logs
    select * from jsonb_populate_recordset(null::public.product_import_logs, v_p->'product_import_logs');

  insert into public.system_reset_audit_logs (action, performed_by, backup_id, summary)
  values ('restore', auth.uid(), v_b.id, v_b.row_counts);

  return jsonb_build_object('ok', true, 'backup_id', v_b.id, 'row_counts', v_b.row_counts);
end $$;

-- =====================================================================
-- 7. RPC: LIST AUDIT LOGS
-- =====================================================================
create or replace function public.list_system_reset_audit_logs()
returns table (
  id           uuid,
  action       text,
  performed_by text,
  performed_at timestamptz,
  backup_id    uuid,
  summary      jsonb
)
language plpgsql security definer set search_path = '' as $$
begin
  if not public.is_admin() then
    raise exception 'NO_PERMISSION: only admins can view reset audit logs';
  end if;

  return query
  select
    l.id,
    l.action,
    public.profile_display_name(l.performed_by) as performed_by,
    l.performed_at,
    l.backup_id,
    l.summary
  from public.system_reset_audit_logs l
  order by l.performed_at desc
  limit 50;
end $$;

grant execute on function
  public.create_system_backup(text),
  public.list_system_backups(),
  public.download_system_backup(uuid),
  public.execute_system_reset(text, text),
  public.restore_system_backup(uuid, text),
  public.list_system_reset_audit_logs()
to authenticated;

notify pgrst, 'reload schema';
