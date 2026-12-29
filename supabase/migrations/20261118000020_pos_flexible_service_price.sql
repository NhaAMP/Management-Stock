-- Migration 15:
-- Support selecting Income Code in POS Cart & Checkout, and bundle pricing
-- when '0001' (CCTV Package) is selected.

drop function if exists public.create_sale(
  uuid, public.currency_code, text, numeric, jsonb,
  public.currency_code, text, jsonb, uuid
);

create or replace function public.create_sale(
  p_customer_id     uuid,
  p_currency        public.currency_code,
  p_sale_type       text,
  p_discount        numeric,
  p_payments        jsonb,
  p_change_currency public.currency_code,
  p_note            text,
  p_items           jsonb,
  p_idempotency_key uuid,
  p_income_code     text    default null,
  p_package_price   numeric default null
) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_scale      integer := case when p_currency = 'KHR' then 0 else 2 end;
  v_type       text := coalesce(p_sale_type, 'retail');
  v_discount   numeric := coalesce(p_discount, 0);
  v_note       text := nullif(btrim(coalesce(p_note, '')), '');
  v_payments   jsonb := coalesce(p_payments, '[]'::jsonb);
  v_inc_override text := nullif(btrim(coalesce(p_income_code, '')), '');
  v_is_pkg     boolean := (v_inc_override = '0001');
  v_today      date := (now() at time zone 'Asia/Phnom_Penh')::date;
  v_rate       numeric(12,2);
  v_manager    boolean;
  v_existing   record;
  v_cust_new   boolean := null;
  v_sale_id    uuid;
  v_no         text;
  v_subtotal   numeric := 0;
  v_total      numeric;
  v_total_usd  numeric(18,4);
  v_remaining  numeric;
  v_conv_sum   numeric := 0;
  v_used       numeric := 0;
  v_change_inv numeric;
  v_change     numeric := 0;
  v_change_cur public.currency_code;
  v_paid       numeric;
  v_status     public.payment_status;
  v_p          record;
  v_usd_price  numeric(18,2);
  v_list       numeric;
  v_price      numeric;
  v_line_total numeric;
  v_code       text;
  v_item_id    uuid;
  v_avg        numeric(18,4);
  v_serials    text[];
  v_count      integer;
  v_updated    integer;
  v_cur        public.currency_code;
  v_conv       numeric;
  v_applied    numeric;
  v_mode       public.cashbook_mode := 'cash';
  v_line_idx   integer := 0;
  it           record;
  pm           record;
begin
  if not public.is_staff_up() then
    raise exception 'NO_PERMISSION: your role cannot make sales';
  end if;
  v_manager := public.is_manager_up();
  if p_idempotency_key is null then
    raise exception 'INVALID_REQUEST: missing request key';
  end if;

  select id, created_by into v_existing
    from public.sales where idempotency_key = p_idempotency_key;
  if found then
    if v_existing.created_by is distinct from auth.uid() then
      raise exception 'INVALID_REQUEST: request key already used';
    end if;
    return public.sale_result(v_existing.id, true);
  end if;

  if p_currency is null then raise exception 'INVALID_REQUEST: currency required'; end if;
  if v_type not in ('retail', 'wholesale') then
    raise exception 'INVALID_REQUEST: invalid sale type';
  end if;
  if v_note is not null and length(v_note) > 500 then
    raise exception 'NOTE_TOO_LONG: note is limited to 500 characters';
  end if;

  if v_inc_override is not null then
    if not exists (
      select 1 from public.income_codes where code = v_inc_override and is_active
    ) then
      raise exception 'INVALID_CODE: selected income code not found or inactive';
    end if;
    if v_inc_override = '0008' then
      v_type := 'wholesale';
    end if;
  end if;

  if v_is_pkg then
    if p_package_price is null or p_package_price < 0 or p_package_price > 1000000000
       or p_package_price <> round(p_package_price, v_scale) then
      raise exception 'INVALID_AMOUNT: invalid CCTV package price';
    end if;
  end if;

  v_rate := public.get_current_rate();
  if v_rate is null then
    raise exception 'EXCHANGE_RATE_MISSING: no exchange rate has been set';
  end if;

  if p_items is null or jsonb_typeof(p_items) <> 'array'
     or jsonb_array_length(p_items) < 1 or jsonb_array_length(p_items) > 200 then
    raise exception 'INVALID_ITEMS: a sale needs between 1 and 200 lines';
  end if;
  if jsonb_typeof(v_payments) <> 'array' or jsonb_array_length(v_payments) > 10 then
    raise exception 'INVALID_REQUEST: invalid payments';
  end if;

  for it in
    select * from jsonb_to_recordset(p_items)
      as x(product_id uuid, quantity integer, unit_price numeric, serials jsonb)
  loop
    if it.product_id is null or it.quantity is null
       or it.quantity < 1 or it.quantity > 100000
       or (it.unit_price is not null and (
             it.unit_price < 0 or it.unit_price > 1000000000
             or it.unit_price <> round(it.unit_price, v_scale))) then
      raise exception 'INVALID_AMOUNT: a line has an invalid quantity or price';
    end if;
  end loop;

  if (select count(*) from jsonb_to_recordset(p_items) as x(product_id uuid))
     <> (select count(distinct product_id) from jsonb_to_recordset(p_items) as x(product_id uuid)) then
    raise exception 'DUPLICATE_PRODUCT: each product may appear only once';
  end if;

  if p_customer_id is not null then
    perform 1 from public.customers where id = p_customer_id and is_active for update;
    if not found then
      raise exception 'CUSTOMER_INVALID: customer not found or inactive';
    end if;
    v_cust_new := not exists (
      select 1 from public.sales where customer_id = p_customer_id and status = 'completed');
  end if;

  v_no := public.next_document_number('sale');
  insert into public.sales
    (sale_no, customer_id, sale_date, currency, exchange_rate, subtotal, discount_amount,
     total_amount, total_usd, paid_amount, payment_status, note, created_by,
     idempotency_key, sale_type, customer_was_new)
  values
    (v_no, p_customer_id, v_today, p_currency, v_rate, 0, 0, 0, 0, 0, 'unpaid', v_note,
     auth.uid(), p_idempotency_key, v_type, v_cust_new)
  returning id into v_sale_id;

  for it in
    select * from jsonb_to_recordset(p_items)
      as x(product_id uuid, quantity integer, unit_price numeric, serials jsonb)
    order by x.product_id
  loop
    v_line_idx := v_line_idx + 1;

    select p.sku, p.item_type, p.track_serial, p.is_active,
           p.sale_price_usd, p.wholesale_price_usd, c.income_code
      into v_p
      from public.products p
      left join public.categories c on c.id = p.category_id
     where p.id = it.product_id;
    if not found then raise exception 'PRODUCT_NOT_FOUND: product does not exist'; end if;
    if not v_p.is_active then raise exception 'PRODUCT_INACTIVE: product is inactive'; end if;

    if v_is_pkg then
      if v_line_idx = 1 then
        v_line_total := p_package_price;
        v_price := round(p_package_price / it.quantity, v_scale);
      else
        v_line_total := 0;
        v_price := 0;
      end if;
      v_code := '0001';
    else
      v_usd_price := case
        when v_type = 'wholesale' then coalesce(v_p.wholesale_price_usd, v_p.sale_price_usd)
        else v_p.sale_price_usd
      end;
      v_list := case when p_currency = 'USD' then v_usd_price
                     else round(v_usd_price * v_rate / 100) * 100 end;
      v_price := coalesce(it.unit_price, v_list);

      if not v_manager and v_p.item_type <> 'service' and v_price <> v_list then
        raise exception 'PRICE_NOT_ALLOWED: only managers can change prices';
      end if;

      v_line_total := it.quantity * v_price;
      v_code := coalesce(
        v_inc_override,
        case when v_type = 'wholesale' then '0008' else v_p.income_code end
      );
      if v_code is null then
        raise exception 'INCOME_CODE_MISSING: product % has no income code (set one on its category)', v_p.sku;
      end if;
    end if;

    v_avg := 0;
    v_serials := null;

    if v_p.item_type = 'product' then
      perform 1 from public.stock_levels where product_id = it.product_id for update;
      select pc.avg_cost_usd into v_avg
        from public.product_costs pc where pc.product_id = it.product_id;

      if v_p.track_serial then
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
      elsif it.serials is not null and jsonb_typeof(it.serials) = 'array'
            and jsonb_array_length(it.serials) > 0 then
        raise exception 'SERIAL_NOT_ALLOWED: this product does not track serial numbers';
      end if;
    elsif it.serials is not null and jsonb_typeof(it.serials) = 'array'
          and jsonb_array_length(it.serials) > 0 then
      raise exception 'SERIAL_NOT_ALLOWED: services do not have serial numbers';
    end if;

    insert into public.sale_items
      (sale_id, product_id, quantity, unit_price, line_total, income_code)
    values
      (v_sale_id, it.product_id, it.quantity, v_price, v_line_total, v_code)
    returning id into v_item_id;

    insert into public.sale_item_costs (sale_item_id, unit_cost_usd) values (v_item_id, v_avg);

    if v_p.item_type = 'product' then
      insert into public.stock_movements
        (product_id, movement_type, quantity_change, unit_cost_usd,
         reference_type, reference_id, created_by)
      values
        (it.product_id, 'sale_out', -it.quantity, v_avg, 'sale', v_sale_id, auth.uid());

      if v_p.track_serial then
        update public.serial_numbers
           set status = 'sold', sale_item_id = v_item_id
         where product_id = it.product_id
           and serial_number = any (v_serials)
           and status = 'in_stock';
        get diagnostics v_updated = row_count;
        if v_updated <> it.quantity then
          raise exception 'SERIAL_NOT_AVAILABLE: some serial numbers are not in stock';
        end if;
      end if;
    end if;

    v_subtotal := v_subtotal + v_line_total;
  end loop;

  if v_discount < 0 or v_discount > v_subtotal or v_discount <> round(v_discount, v_scale) then
    raise exception 'INVALID_AMOUNT: discount is invalid';
  end if;
  v_total := v_subtotal - v_discount;
  v_total_usd := case when p_currency = 'USD' then v_total
                      else round(v_total / v_rate, 4) end;

  if not v_manager and v_discount > 0 then
    raise exception 'DISCOUNT_NOT_ALLOWED: only managers can apply a discount';
  end if;

  v_remaining := v_total;
  for pm in
    select * from jsonb_to_recordset(v_payments)
      as x(method text, currency text, amount numeric)
  loop
    if pm.method is null or pm.method not in ('cash', 'bank', 'other') then
      raise exception 'INVALID_REQUEST: invalid payment method';
    end if;
    if pm.method <> 'cash' then v_mode := 'transfer'; end if;
    if pm.currency is null or pm.currency not in ('USD', 'KHR') then
      raise exception 'INVALID_REQUEST: invalid payment currency';
    end if;
    v_cur := pm.currency::public.currency_code;
    if pm.amount is null or pm.amount <= 0 or pm.amount > 1000000000
       or pm.amount <> round(pm.amount, case when v_cur = 'KHR' then 0 else 2 end) then
      raise exception 'INVALID_AMOUNT: invalid payment amount';
    end if;

    v_conv := case
      when v_cur = p_currency then pm.amount
      when p_currency = 'USD' then round(pm.amount / v_rate, 2)
      else round(pm.amount * v_rate / 100) * 100
    end;
    v_conv_sum := v_conv_sum + v_conv;

    v_applied := least(v_conv, v_remaining);
    if v_applied > 0 then
      insert into public.payments
        (sale_id, method, amount, currency, exchange_rate, amount_applied, created_by)
      values
        (v_sale_id, pm.method, pm.amount, v_cur, v_rate, v_applied, auth.uid());
      v_remaining := v_remaining - v_applied;
      v_used := v_used + v_applied;
    end if;
  end loop;

  if v_conv_sum > v_total then
    v_change_inv := v_conv_sum - v_total;
    v_change_cur := coalesce(p_change_currency, p_currency);
    v_change := case
      when v_change_cur = p_currency then v_change_inv
      when p_currency = 'USD' and v_change_cur = 'KHR' then round(v_change_inv * v_rate / 100) * 100
      else round(v_change_inv / v_rate, 2)
    end;
  else
    v_change_cur := null;
  end if;

  v_paid := least(v_used, v_total);
  v_status := case
    when v_paid >= v_total then 'paid'::public.payment_status
    when v_paid > 0 then 'partial'::public.payment_status
    else 'unpaid'::public.payment_status
  end;

  update public.sales
     set subtotal = v_subtotal,
         discount_amount = v_discount,
         total_amount = v_total,
         total_usd = v_total_usd,
         paid_amount = v_paid,
         change_amount = v_change,
         change_currency = v_change_cur,
         payment_status = v_status
   where id = v_sale_id;

  perform public.post_sale_income(v_sale_id, v_paid, v_mode);

  return public.sale_result(v_sale_id, false);
end $$;

grant execute on function public.create_sale(
  uuid, public.currency_code, text, numeric, jsonb,
  public.currency_code, text, jsonb, uuid, text, numeric
) to authenticated;

notify pgrst, 'reload schema';
