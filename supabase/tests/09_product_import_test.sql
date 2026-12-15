-- =====================================================================
-- 12 TESTS: bulk product import (dry run, real import, rules, RLS)
-- Run in Supabase SQL Editor (rolls back at the end).
-- =====================================================================
do $$
declare
  v_admin uuid;
  v_staff uuid;
  v_res   jsonb;
  v_rows  jsonb;
  n       integer;
begin
  select id into v_admin from public.profiles where role = 'admin' and is_active limit 1;
  select id into v_staff from public.profiles where role = 'staff' and is_active limit 1;
  if v_admin is null then raise exception 'No active admin found'; end if;

  if v_staff is null then
    v_staff := gen_random_uuid();
    insert into auth.users (id, email, raw_user_meta_data)
    values (v_staff, 'test-imp-stf-' || v_staff || '@example.com', '{"full_name":"Test Staff"}'::jsonb);
    update public.profiles set role = 'staff', is_active = true where id = v_staff;
  end if;

  -- 1. Staff must be refused
  perform set_config('request.jwt.claims',
    json_build_object('sub', v_staff, 'role', 'authenticated')::text, true);
  set local role authenticated;

  begin
    perform public.import_products('[]'::jsonb, true);
    raise exception 'FAIL 1: staff allowed to import';
  exception when others then
    if sqlerrm not like 'NO_PERMISSION%' then raise; end if;
  end;

  -- 2. Admin setup: 1 category, 1 brand, 1 existing product
  perform set_config('request.jwt.claims',
    json_build_object('sub', v_admin, 'role', 'authenticated')::text, true);

  insert into public.categories (name) values ('ImpCat') on conflict do nothing;
  insert into public.brands (name) values ('ImpBrand') on conflict do nothing;
  insert into public.products (sku, name, sale_price_usd) values ('IMP-EXIST', 'Existing Item', 10);

  v_rows := jsonb_build_array(
    jsonb_build_object(
      'sku', 'IMP-NEW-1', 'name', 'New Camera', 'item_type', 'product',
      'category', 'ImpCat', 'brand', 'ImpBrand', 'unit', 'pcs',
      'sale_price_usd', 55, 'wholesale_price_usd', 45,
      'low_stock_threshold', 3, 'track_serial', false,
      'opening_qty', 10, 'opening_unit_cost', 30
    ),
    jsonb_build_object(
      'sku', 'IMP-EXIST', 'name', 'Should Not Overwrite', 'sale_price_usd', 999
    ),
    jsonb_build_object(
      'sku', 'IMP-SER-1', 'name', 'Serial With Qty', 'track_serial', true, 'opening_qty', 5
    ),
    jsonb_build_object(
      'sku', 'IMP-BAD-CAT', 'name', 'Missing Cat', 'category', 'NoSuchCategory'
    )
  );

  -- 3. Dry run saves nothing
  v_res := public.import_products(v_rows, true);
  if (v_res ->> 'imported')::integer <> 1 or (v_res ->> 'skipped')::integer <> 3 then
    raise exception 'FAIL 2: dry run counts wrong: %', v_res;
  end if;
  select count(*) into n from public.products where sku = 'IMP-NEW-1';
  if n <> 0 then raise exception 'FAIL 3: dry run inserted product'; end if;

  -- 4. Real import saves valid row + opening stock + log, leaves existing unchanged
  v_res := public.import_products(v_rows, false);
  if (v_res ->> 'imported')::integer <> 1 or (v_res ->> 'skipped')::integer <> 3 then
    raise exception 'FAIL 4: real import counts wrong: %', v_res;
  end if;

  select count(*) into n from public.v_inventory where sku = 'IMP-NEW-1' and quantity_on_hand = 10;
  if n <> 1 then raise exception 'FAIL 5: opening stock not recorded'; end if;

  select count(*) into n from public.products where sku = 'IMP-EXIST' and sale_price_usd = 10;
  if n <> 1 then raise exception 'FAIL 6: existing SKU was modified'; end if;

  select count(*) into n from public.product_import_logs where imported_count = 1 and skipped_count = 3;
  if n < 1 then raise exception 'FAIL 7: import log not created'; end if;

  raise exception 'ALL TESTS PASSED (transaction rolled back on purpose)';
end $$;
