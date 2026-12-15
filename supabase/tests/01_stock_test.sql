do $$
declare
  v_id  uuid;
  v_qty integer;
  v_bal integer;
begin
  insert into public.products (sku, name, sale_price_usd)
  values ('TEST-001', 'Test Camera', 50)
  returning id into v_id;

  insert into public.stock_movements (product_id, movement_type, quantity_change, unit_cost_usd)
  values (v_id, 'purchase_in', 10, 30);
  select quantity_on_hand into v_qty from public.stock_levels where product_id = v_id;
  if v_qty <> 10 then raise exception 'FAIL 1: expected 10, got %', v_qty; end if;

  insert into public.stock_movements (product_id, movement_type, quantity_change)
  values (v_id, 'sale_out', -4);
  select quantity_on_hand into v_qty from public.stock_levels where product_id = v_id;
  if v_qty <> 6 then raise exception 'FAIL 2: expected 6, got %', v_qty; end if;
  select balance_after into v_bal from public.stock_movements
   where product_id = v_id and movement_type = 'sale_out';
  if v_bal <> 6 then raise exception 'FAIL 2b: balance_after expected 6, got %', v_bal; end if;

  begin
    insert into public.stock_movements (product_id, movement_type, quantity_change)
    values (v_id, 'sale_out', -7);
    raise exception 'FAIL 3: negative stock was allowed';
  exception when others then
    if sqlerrm not like 'INSUFFICIENT_STOCK%' then raise; end if;
  end;
  select quantity_on_hand into v_qty from public.stock_levels where product_id = v_id;
  if v_qty <> 6 then raise exception 'FAIL 3b: stock changed after blocked sale (%).', v_qty; end if;

  insert into public.stock_movements (product_id, movement_type, quantity_change)
  values (v_id, 'sale_out', -6);

  begin
    update public.stock_levels set quantity_on_hand = 999 where product_id = v_id;
    raise exception 'FAIL 5: direct stock edit was allowed';
  exception when others then
    if sqlerrm not like 'DIRECT_STOCK_EDIT%' then raise; end if;
  end;

  begin
    delete from public.stock_movements where product_id = v_id;
    raise exception 'FAIL 6: movement delete was allowed';
  exception when others then
    if sqlerrm not like 'IMMUTABLE_RECORD%' then raise; end if;
  end;

  begin
    insert into public.stock_movements (product_id, movement_type, quantity_change)
    values (v_id, 'sale_out', 5);
    raise exception 'FAIL 7: wrong-sign movement was allowed';
  exception when check_violation then
    null;
  end;

  begin
    insert into public.serial_numbers (product_id, serial_number) values (v_id, 'SN-1');
    raise exception 'FAIL 8: serial accepted for non-serial product';
  exception when others then
    if sqlerrm not like 'NOT_SERIAL_PRODUCT%' then raise; end if;
  end;

  begin
    insert into public.sales (sale_no, currency, exchange_rate, subtotal, total_amount, total_usd)
    values ('T-1', 'KHR', 4100, 100.50, 100.50, 0.02);
    raise exception 'FAIL 9: fractional riel was allowed';
  exception when check_violation then
    null;
  end;

  if public.next_document_number('sale') not like 'INV-%' then
    raise exception 'FAIL 10: bad document number';
  end if;

  raise exception 'ALL TESTS PASSED (transaction rolled back on purpose)';
end $$;
