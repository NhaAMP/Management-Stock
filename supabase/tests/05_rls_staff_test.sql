do $$
declare
  v_admin uuid; v_staff uuid; v_prod uuid; n integer;
begin
  select id into v_admin from public.profiles where role = 'admin' and is_active limit 1;
  select id into v_staff from public.profiles where role = 'staff' and is_active limit 1;
  if v_admin is null then raise exception 'No active admin found'; end if;
  if v_staff is null then raise exception 'Create an ACTIVE staff user first'; end if;

  perform set_config('request.jwt.claims',
    json_build_object('sub', v_admin, 'role', 'authenticated')::text, true);
  insert into public.products (sku, name) values ('RLS-1', 'RLS test') returning id into v_prod;
  perform public.create_purchase(null, current_date, 'USD', 0, 0, 'cash', null,
    jsonb_build_array(jsonb_build_object('product_id', v_prod, 'quantity', 1, 'unit_cost', 5)),
    gen_random_uuid());

  perform set_config('request.jwt.claims',
    json_build_object('sub', v_staff, 'role', 'authenticated')::text, true);
  set local role authenticated;

  select count(*) into n from public.products;      if n < 1 then raise exception 'FAIL 1: staff cannot read products'; end if;
  select count(*) into n from public.purchases;     if n <> 0 then raise exception 'FAIL 2: staff sees % purchases', n; end if;
  select count(*) into n from public.product_costs; if n <> 0 then raise exception 'FAIL 3: staff sees % cost rows', n; end if;

  begin
    insert into public.products (sku, name) values ('RLS-HACK', 'x');
    raise exception 'FAIL 4: staff created a product';
  exception when insufficient_privilege then null;
  end;

  begin
    insert into public.stock_movements (product_id, movement_type, quantity_change)
      values (v_prod, 'adjustment_in', 100);
    raise exception 'FAIL 5: staff wrote a stock movement';
  exception when insufficient_privilege then null;
  end;

  begin
    perform unit_cost_usd from public.stock_movements limit 1;
    raise exception 'FAIL 6: staff read unit_cost_usd';
  exception when insufficient_privilege then null;
  end;

  begin
    perform public.record_stock_movement(v_prod, 'opening', 5, 'opening', null, null, 10);
    raise exception 'FAIL 7: staff recorded opening stock';
  exception when others then
    if sqlerrm not like 'NO_PERMISSION%' then raise; end if;
  end;
  begin
    perform public.create_purchase(null, current_date, 'USD', 0, 0, 'cash', null,
      jsonb_build_array(jsonb_build_object('product_id', v_prod, 'quantity', 1, 'unit_cost', 1)),
      gen_random_uuid());
    raise exception 'FAIL 8: staff created a purchase';
  exception when others then
    if sqlerrm not like 'NO_PERMISSION%' then raise; end if;
  end;

  update public.profiles set role = 'admin' where id = v_staff;
  get diagnostics n = row_count;
  if n <> 0 then raise exception 'FAIL 9: staff changed a profile'; end if;

  insert into public.customers (name, phone) values ('RLS Customer', '011 222 333');
  select count(*) into n from public.v_customers where name = 'RLS Customer';
  if n <> 1 then raise exception 'FAIL 10: customer view'; end if;

  select count(*) into n from public.income_codes;  if n <> 11 then raise exception 'FAIL 11: income codes %', n; end if;
  select count(*) into n from public.expense_codes; if n <> 4 then raise exception 'FAIL 11b: expense codes %', n; end if;
  begin
    insert into public.income_codes (code, name) values ('9999', 'Hack');
    raise exception 'FAIL 11c: staff edited codes';
  exception when insufficient_privilege then null;
  end;

  raise exception 'ALL TESTS PASSED (transaction rolled back on purpose)';
end $$;
