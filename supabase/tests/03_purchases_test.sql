do $$
declare
  v_admin uuid;
  v_staff uuid;
  v_a uuid; v_b uuid; v_c uuid; v_s uuid;
  v_res jsonb; v_res2 jsonb;
  v_key uuid := gen_random_uuid();
  v_qty integer; v_avg numeric; v_last numeric; v_cnt integer;
  v_rate numeric := public.get_current_rate();
begin
  select id into v_admin from public.profiles where role = 'admin' and is_active limit 1;
  if v_admin is null then raise exception 'No active admin found'; end if;
  perform set_config('request.jwt.claims',
    json_build_object('sub', v_admin, 'role', 'authenticated')::text, true);

  insert into public.products (sku, name) values ('T6-A', 'Cable A') returning id into v_a;
  insert into public.products (sku, name) values ('T6-B', 'Cable B') returning id into v_b;
  insert into public.products (sku, name) values ('T6-C', 'Cable C') returning id into v_c;
  insert into public.products (sku, name, track_serial) values ('T6-S', 'NVR S', true) returning id into v_s;

  v_res := public.create_purchase(null, current_date, 'USD', 0, 300, 'cash', null,
    jsonb_build_array(jsonb_build_object('product_id', v_a, 'quantity', 10, 'unit_cost', 30)), v_key);
  select quantity_on_hand into v_qty from public.stock_levels where product_id = v_a;
  select avg_cost_usd, last_cost_usd into v_avg, v_last from public.product_costs where product_id = v_a;
  if v_qty <> 10 or v_avg <> 30 then raise exception 'FAIL 1: qty %, avg %', v_qty, v_avg; end if;
  if (select payment_status from public.purchases where id = (v_res ->> 'purchase_id')::uuid) <> 'paid' then
    raise exception 'FAIL 1b: status'; end if;

  v_res2 := public.create_purchase(null, current_date, 'USD', 0, 300, 'cash', null,
    jsonb_build_array(jsonb_build_object('product_id', v_a, 'quantity', 10, 'unit_cost', 30)), v_key);
  select quantity_on_hand into v_qty from public.stock_levels where product_id = v_a;
  if (v_res2 ->> 'duplicate')::boolean is not true or v_qty <> 10
     or (v_res2 ->> 'purchase_id') <> (v_res ->> 'purchase_id') then
    raise exception 'FAIL 2: duplicate submit not handled'; end if;

  perform public.create_purchase(null, current_date, 'USD', 0, 0, 'cash', null,
    jsonb_build_array(jsonb_build_object('product_id', v_a, 'quantity', 10, 'unit_cost', 40)), gen_random_uuid());
  select quantity_on_hand into v_qty from public.stock_levels where product_id = v_a;
  select avg_cost_usd, last_cost_usd into v_avg, v_last from public.product_costs where product_id = v_a;
  if v_qty <> 20 or v_avg <> 35 or v_last <> 40 then
    raise exception 'FAIL 3: qty %, avg %, last %', v_qty, v_avg, v_last; end if;

  perform public.create_purchase(null, current_date, 'USD', 10, 0, 'cash', null,
    jsonb_build_array(jsonb_build_object('product_id', v_b, 'quantity', 10, 'unit_cost', 10)), gen_random_uuid());
  select avg_cost_usd into v_avg from public.product_costs where product_id = v_b;
  if v_avg <> 9 then raise exception 'FAIL 4: avg %', v_avg; end if;

  perform public.create_purchase(null, current_date, 'KHR', 0, 0, 'cash', null,
    jsonb_build_array(jsonb_build_object('product_id', v_c, 'quantity', 5, 'unit_cost', 41000)), gen_random_uuid());
  select avg_cost_usd into v_avg from public.product_costs where product_id = v_c;
  if v_avg <> round(41000 / v_rate, 4) then raise exception 'FAIL 5: avg %', v_avg; end if;

  begin
    perform public.create_purchase(null, current_date, 'KHR', 0, 0, 'cash', null,
      jsonb_build_array(jsonb_build_object('product_id', v_c, 'quantity', 1, 'unit_cost', 100.5)), gen_random_uuid());
    raise exception 'FAIL 6: fractional riel allowed';
  exception when others then
    if sqlerrm not like 'INVALID_AMOUNT%' then raise; end if;
  end;

  begin
    perform public.create_purchase(null, current_date, 'USD', 0, 0, 'cash', null,
      jsonb_build_array(
        jsonb_build_object('product_id', v_a, 'quantity', 1, 'unit_cost', 1),
        jsonb_build_object('product_id', v_a, 'quantity', 1, 'unit_cost', 1)), gen_random_uuid());
    raise exception 'FAIL 7: duplicate product allowed';
  exception when others then
    if sqlerrm not like 'DUPLICATE_PRODUCT%' then raise; end if;
  end;

  begin
    perform public.create_purchase(null, current_date, 'USD', 0, 999, 'cash', null,
      jsonb_build_array(jsonb_build_object('product_id', v_a, 'quantity', 1, 'unit_cost', 1)), gen_random_uuid());
    raise exception 'FAIL 8: overpayment allowed';
  exception when others then
    if sqlerrm not like 'INVALID_AMOUNT%' then raise; end if;
  end;

  begin
    perform public.create_purchase(null, current_date, 'USD', 0, 0, 'cash', null,
      jsonb_build_array(jsonb_build_object('product_id', v_s, 'quantity', 2, 'unit_cost', 80,
        'serials', jsonb_build_array('a1'))), gen_random_uuid());
    raise exception 'FAIL 9: serial mismatch allowed';
  exception when others then
    if sqlerrm not like 'SERIAL_COUNT_MISMATCH%' then raise; end if;
  end;

  perform public.create_purchase(null, current_date, 'USD', 0, 0, 'cash', null,
    jsonb_build_array(jsonb_build_object('product_id', v_s, 'quantity', 2, 'unit_cost', 80,
      'serials', jsonb_build_array('sn-1', ' sn-2 '))), gen_random_uuid());
  select count(*) into v_cnt from public.serial_numbers
   where product_id = v_s and serial_number in ('SN-1', 'SN-2')
     and status = 'in_stock' and purchase_item_id is not null;
  if v_cnt <> 2 then raise exception 'FAIL 10: serials not registered'; end if;

  begin
    perform public.create_purchase(null, current_date, 'USD', 0, 0, 'cash', null,
      jsonb_build_array(jsonb_build_object('product_id', v_s, 'quantity', 1, 'unit_cost', 80,
        'serials', jsonb_build_array('SN-1'))), gen_random_uuid());
    raise exception 'FAIL 11: duplicate serial allowed';
  exception when unique_violation then null;
  end;
  select quantity_on_hand into v_qty from public.stock_levels where product_id = v_s;
  if v_qty <> 2 then raise exception 'FAIL 11b: stock % after failed purchase', v_qty; end if;

  v_res := public.create_purchase(null, current_date, 'USD', 0, 20, 'cash', null,
    jsonb_build_array(jsonb_build_object('product_id', v_a, 'quantity', 2, 'unit_cost', 50)), gen_random_uuid());
  perform public.add_purchase_payment((v_res ->> 'purchase_id')::uuid, 80, 'bank', null);
  if (select payment_status from public.purchases where id = (v_res ->> 'purchase_id')::uuid) <> 'paid' then
    raise exception 'FAIL 12: not marked paid'; end if;
  begin
    perform public.add_purchase_payment((v_res ->> 'purchase_id')::uuid, 1, 'cash', null);
    raise exception 'FAIL 12b: overpayment allowed';
  exception when others then
    if sqlerrm not like 'OVERPAYMENT%' then raise; end if;
  end;

  select id into v_staff from public.profiles where role = 'staff' and is_active limit 1;
  if v_staff is not null then
    perform set_config('request.jwt.claims',
      json_build_object('sub', v_staff, 'role', 'authenticated')::text, true);
    begin
      perform public.create_purchase(null, current_date, 'USD', 0, 0, 'cash', null,
        jsonb_build_array(jsonb_build_object('product_id', v_a, 'quantity', 1, 'unit_cost', 1)), gen_random_uuid());
      raise exception 'FAIL 13: staff allowed to purchase';
    exception when others then
      if sqlerrm not like 'NO_PERMISSION%' then raise; end if;
    end;
  end if;

  raise exception 'ALL TESTS PASSED (transaction rolled back on purpose)';
end $$;
