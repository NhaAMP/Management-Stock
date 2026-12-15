do $$
declare
  v_admin uuid;
  v_p     uuid;
  v_sn    uuid;
  v_qty   integer;
  v_cost  numeric;
  v_res   jsonb;
  v_stat  public.serial_status;
begin
  select id into v_admin from public.profiles where role = 'admin' and is_active limit 1;
  if v_admin is null then raise exception 'No active admin found'; end if;
  perform set_config('request.jwt.claims',
    json_build_object('sub', v_admin, 'role', 'authenticated')::text, true);

  insert into public.products (sku, name) values ('T5-PLAIN', 'Test Cable') returning id into v_p;
  insert into public.products (sku, name, track_serial)
    values ('T5-SERIAL', 'Test NVR', true) returning id into v_sn;

  v_res := public.record_stock_movement(v_p, 'opening', 10, 'opening', 'initial count', null, 30);
  select quantity_on_hand into v_qty from public.stock_levels where product_id = v_p;
  if v_qty <> 10 or (v_res ->> 'balance_after')::int <> 10 then
    raise exception 'FAIL 1: opening stock'; end if;
  select avg_cost_usd into v_cost from public.product_costs where product_id = v_p;
  if v_cost <> 30 then raise exception 'FAIL 1b: cost not set (%).', v_cost; end if;

  begin
    perform public.record_stock_movement(v_p, 'opening', 5, 'opening', null, null, 30);
    raise exception 'FAIL 2: second opening allowed';
  exception when others then
    if sqlerrm not like 'OPENING_NOT_ALLOWED%' then raise; end if;
  end;

  perform public.record_stock_movement(v_p, 'adjustment_out', 4, 'damaged', null, null, null);
  select quantity_on_hand into v_qty from public.stock_levels where product_id = v_p;
  if v_qty <> 6 then raise exception 'FAIL 3: expected 6, got %', v_qty; end if;

  begin
    perform public.record_stock_movement(v_p, 'adjustment_out', 7, 'lost', null, null, null);
    raise exception 'FAIL 4: negative stock allowed';
  exception when others then
    if sqlerrm not like 'INSUFFICIENT_STOCK%' then raise; end if;
  end;
  select quantity_on_hand into v_qty from public.stock_levels where product_id = v_p;
  if v_qty <> 6 then raise exception 'FAIL 4b: stock changed to %', v_qty; end if;

  begin
    perform public.record_stock_movement(v_p, 'adjustment_out', 1, 'damaged', null, array['X'], null);
    raise exception 'FAIL 5: serials accepted for non-serial product';
  exception when others then
    if sqlerrm not like 'SERIAL_NOT_ALLOWED%' then raise; end if;
  end;

  perform public.record_stock_movement(v_sn, 'adjustment_in', 3, 'found', null,
    array['sn-001', 'SN-002', ' sn-003 '], null);
  select quantity_on_hand into v_qty from public.stock_levels where product_id = v_sn;
  if v_qty <> 3 then raise exception 'FAIL 6: expected 3, got %', v_qty; end if;
  if not exists (select 1 from public.serial_numbers
                  where product_id = v_sn and serial_number = 'SN-003' and status = 'in_stock') then
    raise exception 'FAIL 6b: serial not normalised'; end if;

  begin
    perform public.record_stock_movement(v_sn, 'adjustment_in', 2, 'found', null,
      array['A1', 'A2', 'A3'], null);
    raise exception 'FAIL 7: count mismatch allowed';
  exception when others then
    if sqlerrm not like 'SERIAL_COUNT_MISMATCH%' then raise; end if;
  end;

  begin
    perform public.record_stock_movement(v_sn, 'adjustment_in', 1, 'found', null,
      array['SN-001'], null);
    raise exception 'FAIL 8: duplicate serial allowed';
  exception when unique_violation then
    null;
  end;
  select quantity_on_hand into v_qty from public.stock_levels where product_id = v_sn;
  if v_qty <> 3 then raise exception 'FAIL 8b: stock is % after failed call', v_qty; end if;

  perform public.record_stock_movement(v_sn, 'adjustment_out', 1, 'damaged', null,
    array['SN-001'], null);
  select status into v_stat from public.serial_numbers
   where product_id = v_sn and serial_number = 'SN-001';
  select quantity_on_hand into v_qty from public.stock_levels where product_id = v_sn;
  if v_stat <> 'damaged' or v_qty <> 2 then raise exception 'FAIL 9: serial write-off'; end if;

  begin
    perform public.record_stock_movement(v_sn, 'adjustment_out', 1, 'damaged', null,
      array['SN-001'], null);
    raise exception 'FAIL 10: serial removed twice';
  exception when others then
    if sqlerrm not like 'SERIAL_NOT_AVAILABLE%' then raise; end if;
  end;
  select quantity_on_hand into v_qty from public.stock_levels where product_id = v_sn;
  if v_qty <> 2 then raise exception 'FAIL 10b: stock is %', v_qty; end if;

  begin
    perform public.record_stock_movement(v_sn, 'adjustment_out', 1, 'lost', null,
      array['SN-002'], null);
    raise exception 'FAIL 11: lost allowed for serial product';
  exception when others then
    if sqlerrm not like 'INVALID_REASON%' then raise; end if;
  end;

  perform set_config('request.jwt.claims',
    json_build_object('sub', gen_random_uuid(), 'role', 'authenticated')::text, true);
  begin
    perform public.record_stock_movement(v_p, 'adjustment_in', 1, 'found', null, null, null);
    raise exception 'FAIL 12: unauthorised caller allowed';
  exception when others then
    if sqlerrm not like 'NO_PERMISSION%' then raise; end if;
  end;

  raise exception 'ALL TESTS PASSED (transaction rolled back on purpose)';
end $$;
