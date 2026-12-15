-- =====================================================================
-- PURCHASES: create_purchase, add_purchase_payment
-- =====================================================================

alter table public.purchases add column idempotency_key uuid;
create unique index purchases_idempotency_key_unique
  on public.purchases (idempotency_key) where idempotency_key is not null;

create function public.create_purchase(
  p_supplier_id    uuid,
  p_purchase_date  date,
  p_currency       public.currency_code,
  p_discount       numeric,
  p_paid           numeric,
  p_payment_method text,
  p_note           text,
  p_items          jsonb,
  p_idempotency_key uuid
) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_scale     integer := case when p_currency = 'KHR' then 0 else 2 end;
  v_today     date := (now() at time zone 'Asia/Phnom_Penh')::date;
  v_date      date := coalesce(p_purchase_date, (now() at time zone 'Asia/Phnom_Penh')::date);
  v_discount  numeric := coalesce(p_discount, 0);
  v_paid      numeric := coalesce(p_paid, 0);
  v_method    text := coalesce(p_payment_method, 'cash');
  v_note      text := nullif(btrim(coalesce(p_note, '')), '');
  v_rate      numeric(12,2);
  v_existing  record;
  v_subtotal  numeric;
  v_total     numeric;
  v_total_usd numeric(18,4);
  v_factor    numeric;
  v_status    public.payment_status;
  v_purchase_id uuid;
  v_no        text;
  v_item_id   uuid;
  v_track     boolean;
  v_active    boolean;
  v_serials   text[];
  v_count     integer;
  v_cost_usd  numeric(18,4);
  v_old_qty   integer;
  v_old_avg   numeric;
  v_new_avg   numeric(18,4);
  it          record;
begin
  if not public.is_manager_up() then
    raise exception 'NO_PERMISSION: only managers can record purchases';
  end if;
  if p_idempotency_key is null then
    raise exception 'INVALID_REQUEST: missing request key';
  end if;

  select id, purchase_no, created_by into v_existing
    from public.purchases where idempotency_key = p_idempotency_key;
  if found then
    if v_existing.created_by is distinct from auth.uid() then
      raise exception 'INVALID_REQUEST: request key already used';
    end if;
    return jsonb_build_object('purchase_id', v_existing.id,
                              'purchase_no', v_existing.purchase_no, 'duplicate', true);
  end if;

  if p_currency is null then raise exception 'INVALID_REQUEST: currency required'; end if;
  if v_date > v_today then raise exception 'INVALID_DATE: purchase date is in the future'; end if;
  if v_note is not null and length(v_note) > 500 then
    raise exception 'NOTE_TOO_LONG: note is limited to 500 characters';
  end if;
  if v_method not in ('cash', 'bank', 'other') then
    raise exception 'INVALID_REQUEST: invalid payment method';
  end if;

  if p_supplier_id is not null and not exists (
    select 1 from public.suppliers where id = p_supplier_id and is_active
  ) then
    raise exception 'SUPPLIER_INVALID: supplier not found or inactive';
  end if;

  v_rate := public.get_current_rate();
  if v_rate is null then
    raise exception 'EXCHANGE_RATE_MISSING: no exchange rate has been set';
  end if;

  if p_items is null or jsonb_typeof(p_items) <> 'array'
     or jsonb_array_length(p_items) < 1 or jsonb_array_length(p_items) > 200 then
    raise exception 'INVALID_ITEMS: a purchase needs between 1 and 200 lines';
  end if;

  for it in
    select * from jsonb_to_recordset(p_items)
      as x(product_id uuid, quantity integer, unit_cost numeric, serials jsonb)
  loop
    if it.product_id is null or it.quantity is null or it.unit_cost is null
       or it.quantity < 1 or it.quantity > 100000
       or it.unit_cost < 0 or it.unit_cost > 1000000000
       or it.unit_cost <> round(it.unit_cost, v_scale) then
      raise exception 'INVALID_AMOUNT: a line has an invalid quantity or cost';
    end if;
  end loop;

  if (select count(*) from jsonb_to_recordset(p_items) as x(product_id uuid))
     <> (select count(distinct product_id) from jsonb_to_recordset(p_items) as x(product_id uuid)) then
    raise exception 'DUPLICATE_PRODUCT: each product may appear only once';
  end if;

  select coalesce(sum(quantity * unit_cost), 0) into v_subtotal
    from jsonb_to_recordset(p_items) as x(quantity integer, unit_cost numeric);

  if v_discount < 0 or v_discount > v_subtotal or v_discount <> round(v_discount, v_scale) then
    raise exception 'INVALID_AMOUNT: invalid discount';
  end if;
  v_total := v_subtotal - v_discount;
  if v_paid < 0 or v_paid > v_total or v_paid <> round(v_paid, v_scale) then
    raise exception 'INVALID_AMOUNT: invalid paid amount';
  end if;

  v_total_usd := case when p_currency = 'USD' then v_total else round(v_total / v_rate, 4) end;
  v_factor    := case when v_subtotal = 0 then 1 else v_total / v_subtotal end;
  v_status    := case when v_paid >= v_total then 'paid'
                      when v_paid > 0 then 'partial'
                      else 'unpaid' end;

  v_no := public.next_document_number('purchase');
  insert into public.purchases
    (purchase_no, supplier_id, purchase_date, currency, exchange_rate,
     subtotal, discount_amount, total_amount, total_usd, paid_amount,
     payment_status, note, created_by, idempotency_key)
  values
    (v_no, p_supplier_id, v_date, p_currency, v_rate,
     v_subtotal, v_discount, v_total, v_total_usd, v_paid,
     v_status, v_note, auth.uid(), p_idempotency_key)
  returning id into v_purchase_id;

  for it in
    select * from jsonb_to_recordset(p_items)
      as x(product_id uuid, quantity integer, unit_cost numeric, serials jsonb)
    order by x.product_id
  loop
    select p.track_serial, p.is_active into v_track, v_active
      from public.products p where p.id = it.product_id;
    if not found then raise exception 'PRODUCT_NOT_FOUND: product does not exist'; end if;
    if not v_active then raise exception 'PRODUCT_INACTIVE: product is inactive'; end if;

    select sl.quantity_on_hand into v_old_qty
      from public.stock_levels sl where sl.product_id = it.product_id for update;
    select pc.avg_cost_usd into v_old_avg
      from public.product_costs pc where pc.product_id = it.product_id for update;

    v_serials := null;
    if v_track then
      if it.serials is null or jsonb_typeof(it.serials) <> 'array' then
        raise exception 'SERIAL_COUNT_MISMATCH: serial numbers are required';
      end if;
      select array_agg(upper(btrim(s))) into v_serials
        from jsonb_array_elements_text(it.serials) as s where btrim(s) <> '';
      v_count := coalesce(cardinality(v_serials), 0);
      if v_count <> (select count(distinct y) from unnest(v_serials) as y) then
        raise exception 'DUPLICATE_SERIAL_INPUT: the same serial number was entered twice';
      end if;
      if v_count <> it.quantity then
        raise exception 'SERIAL_COUNT_MISMATCH: % serial numbers for quantity %', v_count, it.quantity;
      end if;
      if exists (select 1 from unnest(v_serials) as y where length(y) > 100) then
        raise exception 'SERIAL_TOO_LONG: serial numbers are limited to 100 characters';
      end if;
    elsif it.serials is not null and jsonb_typeof(it.serials) = 'array'
          and jsonb_array_length(it.serials) > 0 then
      raise exception 'SERIAL_NOT_ALLOWED: this product does not track serial numbers';
    end if;

    v_cost_usd := round(
      (case when p_currency = 'USD' then it.unit_cost else it.unit_cost / v_rate end) * v_factor, 4);

    insert into public.purchase_items
      (purchase_id, product_id, quantity, unit_cost, unit_cost_usd, line_total)
    values
      (v_purchase_id, it.product_id, it.quantity, it.unit_cost, v_cost_usd,
       it.quantity * it.unit_cost)
    returning id into v_item_id;

    insert into public.stock_movements
      (product_id, movement_type, quantity_change, unit_cost_usd,
       reference_type, reference_id, created_by)
    values
      (it.product_id, 'purchase_in', it.quantity, v_cost_usd,
       'purchase', v_purchase_id, auth.uid());

    if v_track then
      insert into public.serial_numbers (product_id, serial_number, purchase_item_id)
      select it.product_id, y, v_item_id from unnest(v_serials) as y;
    end if;

    v_new_avg := round(
      (v_old_qty * v_old_avg + it.quantity * v_cost_usd) / (v_old_qty + it.quantity), 4);
    update public.product_costs
       set avg_cost_usd = v_new_avg, last_cost_usd = v_cost_usd, updated_at = now()
     where product_id = it.product_id;
  end loop;

  if v_paid > 0 then
    insert into public.payments
      (purchase_id, method, currency, amount, exchange_rate, amount_applied, created_by)
    values
      (v_purchase_id, v_method, p_currency, v_paid, v_rate, v_paid, auth.uid());
  end if;

  return jsonb_build_object('purchase_id', v_purchase_id, 'purchase_no', v_no, 'duplicate', false);
end $$;

create function public.add_purchase_payment(
  p_purchase_id uuid,
  p_amount      numeric,
  p_method      text,
  p_note        text default null
) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_p      public.purchases%rowtype;
  v_scale  integer;
  v_paid   numeric;
  v_status public.payment_status;
begin
  if not public.is_manager_up() then
    raise exception 'NO_PERMISSION: only managers can record payments';
  end if;
  if p_method is null or p_method not in ('cash', 'bank', 'other') then
    raise exception 'INVALID_REQUEST: invalid payment method';
  end if;

  select * into v_p from public.purchases where id = p_purchase_id for update;
  if not found then raise exception 'PURCHASE_NOT_FOUND: purchase does not exist'; end if;
  if v_p.status <> 'completed' then
    raise exception 'PURCHASE_VOID: cannot pay a voided purchase';
  end if;

  v_scale := case when v_p.currency = 'KHR' then 0 else 2 end;
  if p_amount is null or p_amount <= 0 or p_amount <> round(p_amount, v_scale) then
    raise exception 'INVALID_AMOUNT: invalid payment amount';
  end if;
  if v_p.paid_amount + p_amount > v_p.total_amount then
    raise exception 'OVERPAYMENT: payment is more than the balance';
  end if;

  v_paid := v_p.paid_amount + p_amount;
  v_status := case when v_paid >= v_p.total_amount then 'paid' else 'partial' end;

  insert into public.payments
    (purchase_id, method, currency, amount, exchange_rate, amount_applied, note, created_by)
  values
    (p_purchase_id, p_method, v_p.currency, p_amount, v_p.exchange_rate, p_amount,
     nullif(btrim(coalesce(p_note, '')), ''), auth.uid());

  update public.purchases
     set paid_amount = v_paid, payment_status = v_status
   where id = p_purchase_id;

  return jsonb_build_object('paid_amount', v_paid, 'payment_status', v_status);
end $$;

revoke all on function public.create_purchase(
  uuid, date, public.currency_code, numeric, numeric, text, text, jsonb, uuid
) from public, anon;
grant execute on function public.create_purchase(
  uuid, date, public.currency_code, numeric, numeric, text, text, jsonb, uuid
) to authenticated;

revoke all on function public.add_purchase_payment(uuid, numeric, text, text) from public, anon;
grant execute on function public.add_purchase_payment(uuid, numeric, text, text) to authenticated;
