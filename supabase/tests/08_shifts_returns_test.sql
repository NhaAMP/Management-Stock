-- =====================================================================
-- 6D & 6E-2 TESTS: shifts, auto-posted sale income, void_sale, returns
-- Run in Supabase SQL Editor (rolls back at the end).
-- =====================================================================
do $$
declare
  v_admin   uuid;
  v_manager uuid;
  v_staff   uuid;
  v_cat     uuid;
  v_prod    uuid;
  v_sale1   uuid;
  v_sale2   uuid;
  v_si2     uuid;
  v_res     jsonb;
  v_stock   integer;
  n         integer;
begin
  select id into v_admin   from public.profiles where role = 'admin'   and is_active limit 1;
  select id into v_manager from public.profiles where role = 'manager' and is_active limit 1;
  select id into v_staff   from public.profiles where role = 'staff'   and is_active limit 1;
  if v_admin is null then raise exception 'No active admin found'; end if;

  if v_manager is null then
    v_manager := gen_random_uuid();
    insert into auth.users (id, email, raw_user_meta_data)
    values (v_manager, 'test-mgr-' || v_manager || '@example.com', '{"full_name":"Test Manager"}'::jsonb);
    update public.profiles set role = 'manager', is_active = true where id = v_manager;
  end if;
  if v_staff is null then
    v_staff := gen_random_uuid();
    insert into auth.users (id, email, raw_user_meta_data)
    values (v_staff, 'test-stf-' || v_staff || '@example.com', '{"full_name":"Test Staff"}'::jsonb);
    update public.profiles set role = 'staff', is_active = true where id = v_staff;
  end if;

  -- Setup category & product as admin
  perform set_config('request.jwt.claims',
    json_build_object('sub', v_admin, 'role', 'authenticated')::text, true);
  set local role authenticated;

  insert into public.categories (name, income_code) values ('Test Cat ' || gen_random_uuid(), '0001')
  returning id into v_cat;

  insert into public.products (sku, name, category_id, sale_price_usd, wholesale_price_usd)
  values ('POS-6D-' || substr(gen_random_uuid()::text, 1, 6), 'Test Camera', v_cat, 100, 80)
  returning id into v_prod;

  perform public.record_stock_movement(v_prod, 'opening', 10, 'opening', null, null, 50);

  -- 1. Staff opens shift with $100 + 200,000 KHR
  perform set_config('request.jwt.claims',
    json_build_object('sub', v_staff, 'role', 'authenticated')::text, true);

  perform public.open_shift(100, 200000, 'Morning shift');

  -- Cannot open a second shift while one is open
  begin
    perform public.open_shift(0, 0, null);
    raise exception 'FAIL 1: opened duplicate shift';
  exception when others then
    if sqlerrm not like 'SHIFT_ALREADY_OPEN%' then raise; end if;
  end;

  -- 2. Staff makes a wholesale sale (1 unit @ $80 fixed wholesale price) paid $80 cash
  v_res := public.create_sale(
    null, 'USD', 'wholesale', 0,
    jsonb_build_array(jsonb_build_object('method', 'cash', 'currency', 'USD', 'amount', 80)),
    'USD', null,
    jsonb_build_array(jsonb_build_object('product_id', v_prod, 'quantity', 1)),
    gen_random_uuid()
  );
  v_sale1 := (v_res ->> 'sale_id')::uuid;

  -- Verify auto-posted into income_entries under code 0008 (wholesale)
  select count(*) into n from public.income_entries
   where sale_id = v_sale1 and income_code = '0008' and cash_in = 80 and status = 'completed';
  if n <> 1 then raise exception 'FAIL 2: sale did not auto-post to income_entries'; end if;

  -- Close shift: expected USD = 100 + 80 = 180, expected KHR = 200000
  v_res := public.close_shift(175, 200000, 'Short $5');
  if (v_res ->> 'expected_usd')::numeric <> 180 or (v_res ->> 'diff_usd')::numeric <> -5 then
    raise exception 'FAIL 3: shift close math wrong: %', v_res;
  end if;

  -- 3. Staff makes a retail sale (2 units @ $100 = $200)
  v_res := public.create_sale(
    null, 'USD', 'retail', 0,
    jsonb_build_array(jsonb_build_object('method', 'cash', 'currency', 'USD', 'amount', 200)),
    'USD', null,
    jsonb_build_array(jsonb_build_object('product_id', v_prod, 'quantity', 2)),
    gen_random_uuid()
  );
  v_sale2 := (v_res ->> 'sale_id')::uuid;

  -- Staff CANNOT void sale
  begin
    perform public.void_sale(v_sale1, 'Test');
    raise exception 'FAIL 4: staff voided sale';
  exception when others then
    if sqlerrm not like 'NO_PERMISSION%' then raise; end if;
  end;

  -- 4. Manager voids v_sale1 -> stock goes from 7 to 8, income_entry voided
  perform set_config('request.jwt.claims',
    json_build_object('sub', v_manager, 'role', 'authenticated')::text, true);

  perform public.void_sale(v_sale1, 'Customer cancelled');
  select quantity_on_hand into v_stock from public.stock_levels where product_id = v_prod;
  if v_stock <> 8 then raise exception 'FAIL 5: stock after void expected 8, got %', v_stock; end if;

  select count(*) into n from public.income_entries where sale_id = v_sale1 and status = 'void';
  if n <> 1 then raise exception 'FAIL 6: auto-posted income entry not voided'; end if;

  -- 5. Manager returns 1 unit from v_sale2 -> stock goes from 8 to 9
  select id into v_si2 from public.sale_items where sale_id = v_sale2 limit 1;
  perform public.create_sale_return(
    v_sale2,
    jsonb_build_array(jsonb_build_object('sale_item_id', v_si2, 'quantity', 1)),
    'Defective item',
    gen_random_uuid()
  );
  select quantity_on_hand into v_stock from public.stock_levels where product_id = v_prod;
  if v_stock <> 9 then raise exception 'FAIL 7: stock after return expected 9, got %', v_stock; end if;

  -- Cannot return more than remaining (only 1 left)
  begin
    perform public.create_sale_return(
      v_sale2,
      jsonb_build_array(jsonb_build_object('sale_item_id', v_si2, 'quantity', 2)),
      'Too many',
      gen_random_uuid()
    );
    raise exception 'FAIL 8: returned more than sold';
  exception when others then
    if sqlerrm not like 'INVALID_AMOUNT%' then raise; end if;
  end;

  raise exception 'ALL 6D & 6E-2 TESTS PASSED (transaction rolled back on purpose)';
end $$;
