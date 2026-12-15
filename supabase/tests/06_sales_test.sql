do $$
declare
  v_admin uuid; v_staff uuid;
  v_cat uuid; v_cat_svc uuid; v_cat_none uuid;
  v_a uuid; v_svc uuid; v_ser uuid; v_nc uuid; v_cust uuid;
  v_res jsonb; v_res2 jsonb; v_key uuid := gen_random_uuid();
  v_rate numeric := public.get_current_rate();
  v_exp numeric; v_qty integer; n integer; r record; v_sale uuid;
begin
  if v_rate is null then raise exception 'Set an exchange rate first'; end if;
  select id into v_admin from public.profiles where role = 'admin' and is_active limit 1;
  select id into v_staff from public.profiles where role = 'staff' and is_active limit 1;
  if v_admin is null then raise exception 'No active admin found'; end if;
  perform set_config('request.jwt.claims',
    json_build_object('sub', v_admin, 'role', 'authenticated')::text, true);

  insert into public.categories (name, income_code) values ('T6B Cameras', '0001') returning id into v_cat;
  insert into public.categories (name, income_code) values ('T6B Install', '0004') returning id into v_cat_svc;
  insert into public.categories (name) values ('T6B No code') returning id into v_cat_none;

  insert into public.products (sku, name, category_id, sale_price_usd)
    values ('T6B-A', 'Camera A', v_cat, 100) returning id into v_a;
  insert into public.products (sku, name, category_id, sale_price_usd, item_type, unit)
    values ('T6B-SVC', 'Installation', v_cat_svc, 15, 'service', 'job') returning id into v_svc;
  insert into public.products (sku, name, category_id, sale_price_usd, track_serial)
    values ('T6B-S', 'NVR S', v_cat, 300, true) returning id into v_ser;
  insert into public.products (sku, name, category_id, sale_price_usd)
    values ('T6B-N', 'No code item', v_cat_none, 10) returning id into v_nc;

  perform public.create_purchase(null, current_date, 'USD', 0, 0, 'cash', null,
    jsonb_build_array(jsonb_build_object('product_id', v_a, 'quantity', 20, 'unit_cost', 60)), gen_random_uuid());
  perform public.create_purchase(null, current_date, 'USD', 0, 0, 'cash', null,
    jsonb_build_array(jsonb_build_object('product_id', v_ser, 'quantity', 3, 'unit_cost', 200,
      'serials', jsonb_build_array('sn-1', 'sn-2', 'sn-3'))), gen_random_uuid());
  perform public.create_purchase(null, current_date, 'USD', 0, 0, 'cash', null,
    jsonb_build_array(jsonb_build_object('product_id', v_nc, 'quantity', 5, 'unit_cost', 5)), gen_random_uuid());

  insert into public.customers (name) values ('T6B Customer') returning id into v_cust;

  -- 1
  v_res := public.create_sale(null, 'USD', 'retail', 0,
    jsonb_build_array(jsonb_build_object('method', 'cash', 'currency', 'USD', 'amount', 200)),
    null, null, jsonb_build_array(jsonb_build_object('product_id', v_a, 'quantity', 2)), v_key);
  v_sale := (v_res ->> 'sale_id')::uuid;
  select quantity_on_hand into v_qty from public.stock_levels where product_id = v_a;
  if v_qty <> 18 then raise exception 'FAIL 1: stock %', v_qty; end if;
  select * into r from public.sales where id = v_sale;
  if r.total_amount <> 200 or r.paid_amount <> 200 or r.payment_status <> 'paid'
     or r.total_usd <> 200 or r.change_amount <> 0 or r.sale_type <> 'retail' then
    raise exception 'FAIL 1b: totals'; end if;
  if (select income_code from public.sale_items where sale_id = v_sale) <> '0001' then
    raise exception 'FAIL 1c: income code'; end if;
  if (select c.unit_cost_usd from public.sale_item_costs c
        join public.sale_items i on i.id = c.sale_item_id where i.sale_id = v_sale) <> 60 then
    raise exception 'FAIL 1d: cost snapshot'; end if;
  if (select balance_after from public.stock_movements
       where reference_id = v_sale and movement_type = 'sale_out') <> 18 then
    raise exception 'FAIL 1e: movement'; end if;

  -- 2
  v_res2 := public.create_sale(null, 'USD', 'retail', 0,
    jsonb_build_array(jsonb_build_object('method', 'cash', 'currency', 'USD', 'amount', 200)),
    null, null, jsonb_build_array(jsonb_build_object('product_id', v_a, 'quantity', 2)), v_key);
  select quantity_on_hand into v_qty from public.stock_levels where product_id = v_a;
  if (v_res2 ->> 'duplicate')::boolean is not true or v_qty <> 18
     or v_res2 ->> 'sale_id' <> v_res ->> 'sale_id' then
    raise exception 'FAIL 2: duplicate submit'; end if;

  -- 3
  begin
    perform public.create_sale(null, 'USD', 'retail', 0,
      jsonb_build_array(jsonb_build_object('method', 'cash', 'currency', 'USD', 'amount', 99999)),
      null, null, jsonb_build_array(jsonb_build_object('product_id', v_a, 'quantity', 999)),
      gen_random_uuid());
    raise exception 'FAIL 3: oversell allowed';
  exception when others then
    if sqlerrm not like 'INSUFFICIENT_STOCK%' then raise; end if;
  end;
  select quantity_on_hand into v_qty from public.stock_levels where product_id = v_a;
  if v_qty <> 18 then raise exception 'FAIL 3b: stock %', v_qty; end if;

  -- 4
  v_res := public.create_sale(null, 'USD', 'retail', 0,
    jsonb_build_array(jsonb_build_object('method', 'cash', 'currency', 'USD', 'amount', 120)),
    'USD', null, jsonb_build_array(jsonb_build_object('product_id', v_a, 'quantity', 1)), gen_random_uuid());
  v_sale := (v_res ->> 'sale_id')::uuid;
  select * into r from public.sales where id = v_sale;
  if r.paid_amount <> 100 or r.change_amount <> 20 or r.change_currency <> 'USD' then
    raise exception 'FAIL 4: change (paid %, change %)', r.paid_amount, r.change_amount; end if;
  if (select amount from public.payments where sale_id = v_sale) <> 120
     or (select amount_applied from public.payments where sale_id = v_sale) <> 100 then
    raise exception 'FAIL 4b: payment split'; end if;

  -- 5
  v_res := public.create_sale(null, 'USD', 'retail', 0,
    jsonb_build_array(
      jsonb_build_object('method', 'cash', 'currency', 'USD', 'amount', 50),
      jsonb_build_object('method', 'cash', 'currency', 'KHR', 'amount', round(50 * v_rate))),
    null, null, jsonb_build_array(jsonb_build_object('product_id', v_a, 'quantity', 1)), gen_random_uuid());
  if v_res ->> 'payment_status' <> 'paid' or (v_res ->> 'change_amount')::numeric <> 0 then
    raise exception 'FAIL 5: mixed payment %', v_res; end if;

  -- 6
  v_exp := round(100 * v_rate / 100) * 100;
  v_res := public.create_sale(null, 'KHR', 'retail', 0,
    jsonb_build_array(jsonb_build_object('method', 'cash', 'currency', 'KHR', 'amount', v_exp)),
    null, null, jsonb_build_array(jsonb_build_object('product_id', v_a, 'quantity', 1)), gen_random_uuid());
  select * into r from public.sales where id = (v_res ->> 'sale_id')::uuid;
  if r.total_amount <> v_exp or r.payment_status <> 'paid'
     or r.total_usd <> round(v_exp / v_rate, 4) then
    raise exception 'FAIL 6: KHR invoice (total %)', r.total_amount; end if;

  -- 7
  begin
    perform public.create_sale(null, 'USD', 'retail', 0,
      jsonb_build_array(jsonb_build_object('method', 'cash', 'currency', 'USD', 'amount', 30)),
      null, null, jsonb_build_array(jsonb_build_object('product_id', v_a, 'quantity', 1)), gen_random_uuid());
    raise exception 'FAIL 7: walk-in credit allowed';
  exception when others then
    if sqlerrm not like 'CUSTOMER_REQUIRED_FOR_CREDIT%' then raise; end if;
  end;

  v_res := public.create_sale(v_cust, 'USD', 'retail', 0,
    jsonb_build_array(jsonb_build_object('method', 'cash', 'currency', 'USD', 'amount', 30)),
    null, null, jsonb_build_array(jsonb_build_object('product_id', v_a, 'quantity', 1)), gen_random_uuid());
  if v_res ->> 'payment_status' <> 'partial' or v_res ->> 'customer_status' <> 'new' then
    raise exception 'FAIL 7b: %', v_res; end if;
  v_sale := (v_res ->> 'sale_id')::uuid;

  v_res2 := public.add_sale_payment(v_sale, 70, 'USD', 'cash', null);
  if v_res2 ->> 'payment_status' <> 'paid' then raise exception 'FAIL 7c: not paid'; end if;
  begin
    perform public.add_sale_payment(v_sale, 1, 'USD', 'cash', null);
    raise exception 'FAIL 7d: overpayment allowed';
  exception when others then
    if sqlerrm not like 'OVERPAYMENT%' then raise; end if;
  end;

  -- 8
  v_res := public.create_sale(v_cust, 'USD', 'retail', 0,
    jsonb_build_array(jsonb_build_object('method', 'cash', 'currency', 'USD', 'amount', 100)),
    null, null, jsonb_build_array(jsonb_build_object('product_id', v_a, 'quantity', 1)), gen_random_uuid());
  if v_res ->> 'customer_status' <> 'returning' then raise exception 'FAIL 8: %', v_res; end if;
  if (select count(*) from public.v_customers where id = v_cust and sales_count = 2) <> 1 then
    raise exception 'FAIL 8b: customer stats'; end if;

  -- 9
  begin
    perform public.create_sale(null, 'USD', 'retail', 0,
      jsonb_build_array(jsonb_build_object('method', 'bank', 'currency', 'USD', 'amount', 150)),
      null, null, jsonb_build_array(jsonb_build_object('product_id', v_a, 'quantity', 1)), gen_random_uuid());
    raise exception 'FAIL 9: bank overpay allowed';
  exception when others then
    if sqlerrm not like 'OVERPAYMENT%' then raise; end if;
  end;
  begin
    perform public.create_sale(null, 'USD', 'retail', 0,
      jsonb_build_array(
        jsonb_build_object('method', 'cash', 'currency', 'USD', 'amount', 100),
        jsonb_build_object('method', 'cash', 'currency', 'USD', 'amount', 5)),
      null, null, jsonb_build_array(jsonb_build_object('product_id', v_a, 'quantity', 1)), gen_random_uuid());
    raise exception 'FAIL 9b: extra payment allowed';
  exception when others then
    if sqlerrm not like 'PAYMENT_NOT_NEEDED%' then raise; end if;
  end;

  -- 10
  v_res := public.create_sale(null, 'USD', 'retail', 0,
    jsonb_build_array(jsonb_build_object('method', 'cash', 'currency', 'USD', 'amount', 15)),
    null, null, jsonb_build_array(jsonb_build_object('product_id', v_svc, 'quantity', 1)), gen_random_uuid());
  v_sale := (v_res ->> 'sale_id')::uuid;
  if exists (select 1 from public.stock_movements where reference_id = v_sale) then
    raise exception 'FAIL 10: service moved stock'; end if;
  if (select income_code from public.sale_items where sale_id = v_sale) <> '0004' then
    raise exception 'FAIL 10b: service code'; end if;
  if (select c.unit_cost_usd from public.sale_item_costs c
        join public.sale_items i on i.id = c.sale_item_id where i.sale_id = v_sale) <> 0 then
    raise exception 'FAIL 10c: service cost'; end if;

  -- 11
  v_res := public.create_sale(null, 'USD', 'retail', 0,
    jsonb_build_array(jsonb_build_object('method', 'cash', 'currency', 'USD', 'amount', 300)),
    null, null, jsonb_build_array(jsonb_build_object('product_id', v_ser, 'quantity', 1,
      'serials', jsonb_build_array('sn-1'))), gen_random_uuid());
  v_sale := (v_res ->> 'sale_id')::uuid;
  if not exists (
    select 1 from public.serial_numbers s
      join public.sale_items i on i.id = s.sale_item_id
     where s.product_id = v_ser and s.serial_number = 'SN-1'
       and s.status = 'sold' and i.sale_id = v_sale) then
    raise exception 'FAIL 11: serial not sold/linked'; end if;
  select quantity_on_hand into v_qty from public.stock_levels where product_id = v_ser;
  if v_qty <> 2 then raise exception 'FAIL 11b: stock %', v_qty; end if;

  begin
    perform public.create_sale(null, 'USD', 'retail', 0,
      jsonb_build_array(jsonb_build_object('method', 'cash', 'currency', 'USD', 'amount', 300)),
      null, null, jsonb_build_array(jsonb_build_object('product_id', v_ser, 'quantity', 1,
        'serials', jsonb_build_array('SN-1'))), gen_random_uuid());
    raise exception 'FAIL 11c: serial sold twice';
  exception when others then
    if sqlerrm not like 'SERIAL_NOT_AVAILABLE%' then raise; end if;
  end;
  select quantity_on_hand into v_qty from public.stock_levels where product_id = v_ser;
  if v_qty <> 2 then raise exception 'FAIL 11d: stock % after failed sale', v_qty; end if;

  begin
    perform public.create_sale(null, 'USD', 'retail', 0,
      jsonb_build_array(jsonb_build_object('method', 'cash', 'currency', 'USD', 'amount', 600)),
      null, null, jsonb_build_array(jsonb_build_object('product_id', v_ser, 'quantity', 2,
        'serials', jsonb_build_array('SN-2'))), gen_random_uuid());
    raise exception 'FAIL 11e: serial mismatch allowed';
  exception when others then
    if sqlerrm not like 'SERIAL_COUNT_MISMATCH%' then raise; end if;
  end;

  -- 12
  begin
    perform public.create_sale(null, 'USD', 'retail', 0,
      jsonb_build_array(jsonb_build_object('method', 'cash', 'currency', 'USD', 'amount', 10)),
      null, null, jsonb_build_array(jsonb_build_object('product_id', v_nc, 'quantity', 1)), gen_random_uuid());
    raise exception 'FAIL 12: missing income code allowed';
  exception when others then
    if sqlerrm not like 'INCOME_CODE_MISSING%' then raise; end if;
  end;

  -- 13
  v_res := public.create_sale(null, 'USD', 'wholesale', 0,
    jsonb_build_array(jsonb_build_object('method', 'cash', 'currency', 'USD', 'amount', 80)),
    null, null, jsonb_build_array(jsonb_build_object('product_id', v_a, 'quantity', 1, 'unit_price', 80)),
    gen_random_uuid());
  v_sale := (v_res ->> 'sale_id')::uuid;
  if (select income_code from public.sale_items where sale_id = v_sale) <> '0008'
     or (select total_amount from public.sales where id = v_sale) <> 80 then
    raise exception 'FAIL 13: wholesale'; end if;

  -- 14
  if v_staff is not null then
    perform set_config('request.jwt.claims',
      json_build_object('sub', v_staff, 'role', 'authenticated')::text, true);

    begin
      perform public.create_sale(null, 'USD', 'retail', 15,
        jsonb_build_array(jsonb_build_object('method', 'cash', 'currency', 'USD', 'amount', 85)),
        null, null, jsonb_build_array(jsonb_build_object('product_id', v_a, 'quantity', 1)), gen_random_uuid());
      raise exception 'FAIL 14: staff 15 percent discount allowed';
    exception when others then
      if sqlerrm not like 'DISCOUNT_LIMIT%' then raise; end if;
    end;

    v_res := public.create_sale(null, 'USD', 'retail', 10,
      jsonb_build_array(jsonb_build_object('method', 'cash', 'currency', 'USD', 'amount', 90)),
      null, null, jsonb_build_array(jsonb_build_object('product_id', v_a, 'quantity', 1)), gen_random_uuid());
    if (v_res ->> 'total_amount')::numeric <> 90 then raise exception 'FAIL 14b: 10 percent discount'; end if;

    begin
      perform public.create_sale(null, 'USD', 'retail', 0,
        jsonb_build_array(jsonb_build_object('method', 'cash', 'currency', 'USD', 'amount', 80)),
        null, null, jsonb_build_array(jsonb_build_object('product_id', v_a, 'quantity', 1, 'unit_price', 80)),
        gen_random_uuid());
      raise exception 'FAIL 14c: staff changed a price';
    exception when others then
      if sqlerrm not like 'PRICE_NOT_ALLOWED%' then raise; end if;
    end;

    begin
      perform public.create_sale(null, 'USD', 'wholesale', 0,
        jsonb_build_array(jsonb_build_object('method', 'cash', 'currency', 'USD', 'amount', 100)),
        null, null, jsonb_build_array(jsonb_build_object('product_id', v_a, 'quantity', 1)), gen_random_uuid());
      raise exception 'FAIL 14d: staff made a wholesale sale';
    exception when others then
      if sqlerrm not like 'NO_PERMISSION%' then raise; end if;
    end;
  end if;

  -- 15
  perform set_config('request.jwt.claims',
    json_build_object('sub', gen_random_uuid(), 'role', 'authenticated')::text, true);
  begin
    perform public.create_sale(null, 'USD', 'retail', 0,
      jsonb_build_array(jsonb_build_object('method', 'cash', 'currency', 'USD', 'amount', 100)),
      null, null, jsonb_build_array(jsonb_build_object('product_id', v_a, 'quantity', 1)), gen_random_uuid());
    raise exception 'FAIL 15: unauthorised caller allowed';
  exception when others then
    if sqlerrm not like 'NO_PERMISSION%' then raise; end if;
  end;

  raise exception 'ALL TESTS PASSED (transaction rolled back on purpose)';
end $$;
