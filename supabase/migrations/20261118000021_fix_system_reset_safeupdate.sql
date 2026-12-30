-- Migration 21: Add WHERE true to DELETE/UPDATE statements in System Reset & Restore
-- so Supabase's pg_safeupdate extension allows bulk reset and restore.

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

notify pgrst, 'reload schema';
