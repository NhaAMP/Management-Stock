do $$
declare
  v_admin uuid; v_svc uuid; v_prod uuid; v_c1 uuid; v_c2 uuid; v_cat uuid;
  n integer; r record;
begin
  select id into v_admin from public.profiles where role = 'admin' and is_active limit 1;
  if v_admin is null then raise exception 'No active admin found'; end if;
  perform set_config('request.jwt.claims',
    json_build_object('sub', v_admin, 'role', 'authenticated')::text, true);

  insert into public.products (sku, name, item_type, unit)
    values ('T62-SVC', 'Installation', 'service', 'job') returning id into v_svc;
  insert into public.products (sku, name) values ('T62-PRD', 'Camera') returning id into v_prod;
  if exists (select 1 from public.stock_levels where product_id = v_svc)
     or exists (select 1 from public.product_costs where product_id = v_svc) then
    raise exception 'FAIL 1: service has stock or cost row'; end if;
  if not exists (select 1 from public.stock_levels where product_id = v_prod) then
    raise exception 'FAIL 1b: product has no stock row'; end if;

  if exists (select 1 from public.v_inventory where product_id = v_svc) then
    raise exception 'FAIL 2: service in inventory view'; end if;
  if not exists (select 1 from public.v_inventory where product_id = v_prod) then
    raise exception 'FAIL 2b: product missing from inventory view'; end if;

  begin
    insert into public.products (sku, name, item_type, track_serial)
      values ('T62-BAD', 'Bad', 'service', true);
    raise exception 'FAIL 3: serial service allowed';
  exception when check_violation then null;
  end;

  begin
    insert into public.stock_movements (product_id, movement_type, quantity_change)
      values (v_svc, 'adjustment_in', 1);
    raise exception 'FAIL 4: movement for service allowed';
  exception when others then
    if sqlerrm not like 'SERVICE_NO_STOCK%' then raise; end if;
  end;

  begin
    perform public.record_stock_movement(v_svc, 'adjustment_in', 1, 'found', null, null, null);
    raise exception 'FAIL 5: stock function accepted a service';
  exception when others then
    if sqlerrm not like 'SERVICE_NO_STOCK%' then raise; end if;
  end;

  begin
    update public.products set item_type = 'product' where id = v_svc;
    raise exception 'FAIL 6: item type changed';
  exception when others then
    if sqlerrm not like 'ITEM_TYPE_LOCKED%' then raise; end if;
  end;

  if public.normalize_phone('+855 12 345 678') is distinct from '012345678'
     or public.normalize_phone('012-345-678') is distinct from '012345678'
     or public.normalize_phone('0085512345678') is distinct from '012345678'
     or public.normalize_phone('  ') is not null then
    raise exception 'FAIL 7: phone normalisation'; end if;

  insert into public.customers (name, phone) values ('T62 A', '012 345 678') returning id into v_c1;
  begin
    insert into public.customers (name, phone) values ('T62 B', '+855 12 345 678');
    raise exception 'FAIL 8: duplicate phone allowed';
  exception when unique_violation then null;
  end;

  insert into public.customers (name) values ('T62 C');
  insert into public.customers (name) values ('T62 D');
  insert into public.customers (name, phone) values ('T62 E', '098 111 222') returning id into v_c2;

  select sales_count into n from public.v_customers where id = v_c1;
  if n <> 0 then raise exception 'FAIL 10: new customer has % sales', n; end if;

  insert into public.sales (sale_no, customer_id, sale_date, currency, exchange_rate, subtotal, total_amount, total_usd)
    values ('T62-1', v_c1, current_date - 5, 'USD', 4100, 100, 100, 100);
  insert into public.sales (sale_no, customer_id, sale_date, currency, exchange_rate, subtotal, total_amount, total_usd)
    values ('T62-2', v_c1, current_date, 'USD', 4100, 100, 100, 100);
  insert into public.sales (sale_no, customer_id, sale_date, currency, exchange_rate, subtotal, total_amount, total_usd, status)
    values ('T62-3', v_c1, current_date, 'USD', 4100, 500, 500, 500, 'void');

  select * into r from public.v_customers where id = v_c1;
  if r.sales_count <> 2 or r.first_sale_date <> current_date - 5
     or r.last_sale_date <> current_date or r.total_spent_usd <> 200 then
    raise exception 'FAIL 10b: stats wrong (count %, total %)', r.sales_count, r.total_spent_usd;
  end if;
  select sales_count into n from public.v_customers where id = v_c2;
  if n <> 0 then raise exception 'FAIL 10c: other customer affected'; end if;

  if (select count(*) from public.income_codes) <> 11 then raise exception 'FAIL 11: income codes'; end if;
  if (select count(*) from public.expense_groups) <> 8 then raise exception 'FAIL 11b: groups'; end if;
  if (select count(*) from public.expense_codes) <> 43 then raise exception 'FAIL 11c: expense codes'; end if;
  if (select count(*) from public.expense_codes where petty_cash) <> 4 then raise exception 'FAIL 11d: petty cash'; end if;
  if (select count(*) from public.expense_codes where kind <> 'expense') <> 4 then raise exception 'FAIL 11e: kinds'; end if;

  insert into public.categories (name) values ('T62 Category') returning id into v_cat;
  update public.categories set income_code = '0001' where id = v_cat;
  begin
    update public.categories set income_code = '9999' where id = v_cat;
    raise exception 'FAIL 12: invalid income code accepted';
  exception when foreign_key_violation then null;
  end;

  raise exception 'ALL TESTS PASSED (transaction rolled back on purpose)';
end $$;
