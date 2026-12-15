-- =====================================================================
-- 6B: SALES ENGINE: create_sale, add_sale_payment
-- =====================================================================

alter table public.sales
  add column idempotency_key  uuid,
  add column sale_type        text not null default 'retail'
                              check (sale_type in ('retail', 'wholesale')),
  add column customer_was_new boolean,
  add column change_amount    numeric(18,2) not null default 0 check (change_amount >= 0),
  add column change_currency  public.currency_code,
  add constraint sales_change_has_currency
    check (change_amount = 0 or change_currency is not null),
  add constraint sales_change_khr_whole
    check (change_currency is distinct from 'KHR'::public.currency_code
           or change_amount = round(change_amount));

create unique index sales_idempotency_key_unique
  on public.sales (idempotency_key) where idempotency_key is not null;

alter table public.sale_items
  add column income_code text references public.income_codes (code) on delete restrict;
create index sale_items_income_code_idx on public.sale_items (income_code);

create function public.convert_amount(
  p_amount numeric, p_from public.currency_code, p_to public.currency_code, p_rate numeric
) returns numeric
language sql immutable set search_path = '' as $$
  select case
    when p_from = p_to then round(p_amount, case when p_to = 'KHR' then 0 else 2 end)
    when p_from = 'USD' then round(p_amount * p_rate, 0)
    else round(p_amount / p_rate, 2)
  end
$$;

create function public.sale_result(p_sale_id uuid, p_duplicate boolean)
returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'sale_id',         s.id,
    'sale_no',         s.sale_no,
    'currency',        s.currency,
    'total_amount',    s.total_amount,
    'paid_amount',     s.paid_amount,
    'balance',         s.total_amount - s.paid_amount,
    'change_amount',   s.change_amount,
    'change_currency', s.change_currency,
    'payment_status',  s.payment_status,
    'customer_status', case when s.customer_id is null then 'walk_in'
                            when s.customer_was_new then 'new'
                            else 'returning' end,
    'duplicate',       p_duplicate)
  from public.sales s where s.id = p_sale_id
$$;

create function public.create_sale(
  p_customer_id     uuid,
  p_currency        public.currency_code,
  p_sale_type       text,
  p_discount        numeric,
  p_payments        jsonb,
  p_change_currency public.currency_code,
  p_note            text,
  p_items           jsonb,
  p_idempotency_key uuid
) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_scale     integer := case when p_currency = 'KHR' then 0 else 2 end;
  v_type      text := coalesce(p_sale_type, 'retail');
  v_discount  numeric := coalesce(p_discount, 0);
  v_note      text := nullif(btrim(coalesce(p_note, '')), '');
  v_payments  jsonb := coalesce(p_payments, '[]'::jsonb);
  v_today     date := (now() at time zone 'Asia/Phnom_Penh')::date;
  v_rate      numeric(12,2);
  v_manager   boolean;
  v_existing  record;
  v_cust_new  boolean := null;
  v_sale_id   uuid;
  v_no        text;
  v_subtotal  numeric := 0;
  v_total     numeric;
  v_total_usd numeric(18,4);
  v_remaining numeric;
  v_conv_sum  numeric := 0;
  v_used      numeric := 0;
  v_change_inv numeric;
  v_change    numeric := 0;
  v_change_cur public.currency_code;
  v_paid      numeric;
  v_status    public.payment_status;
  v_p         record;
  v_list      numeric;
  v_price     numeric;
  v_code      text;
  v_item_id   uuid;
  v_avg       numeric(18,4);
  v_serials   text[];
  v_count     integer;
  v_updated   integer;
  v_cur       public.currency_code;
  v_conv      numeric;
  v_applied   numeric;
  it          record;
  pm          record;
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
  if v_type = 'wholesale' and not v_manager then
    raise exception 'NO_PERMISSION: only managers can make wholesale sales';
  end if;
  if v_note is not null and length(v_note) > 500 then
    raise exception 'NOTE_TOO_LONG: note is limited to 500 characters';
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
    select p.sku, p.item_type, p.track_serial, p.is_active, p.sale_price_usd, c.income_code
      into v_p
      from public.products p
      left join public.categories c on c.id = p.category_id
     where p.id = it.product_id;
    if not found then raise exception 'PRODUCT_NOT_FOUND: product does not exist'; end if;
    if not v_p.is_active then raise exception 'PRODUCT_INACTIVE: product is inactive'; end if;

    v_list := case when p_currency = 'USD' then v_p.sale_price_usd
                   else round(v_p.sale_price_usd * v_rate / 100) * 100 end;
    v_price := coalesce(it.unit_price, v_list);
    if not v_manager and v_price <> v_list then
      raise exception 'PRICE_NOT_ALLOWED: only managers can change prices';
    end if;

    v_code := case when v_type = 'wholesale' then '0008' else v_p.income_code end;
    if v_code is null then
      raise exception 'INCOME_CODE_MISSING: product % has no income code (set one on its category)', v_p.sku;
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
      (v_sale_id, it.product_id, it.quantity, v_price, it.quantity * v_price, v_code)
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

    v_subtotal := v_subtotal + it.quantity * v_price;
  end loop;

  if v_discount < 0 or v_discount > v_subtotal or v_discount <> round(v_discount, v_scale) then
    raise exception 'INVALID_AMOUNT: invalid discount';
  end if;
  if not v_manager and v_discount * 10 > v_subtotal then
    raise exception 'DISCOUNT_LIMIT: staff can give at most 10 percent discount';
  end if;

  v_total     := v_subtotal - v_discount;
  v_total_usd := case when p_currency = 'USD' then v_total else round(v_total / v_rate, 4) end;
  v_remaining := v_total;

  for pm in
    select x.method, x.currency, x.amount
      from jsonb_to_recordset(v_payments) as x(method text, currency text, amount numeric)
     order by (x.method = 'cash')
  loop
    if pm.method is null or pm.method not in ('cash', 'bank', 'other') then
      raise exception 'INVALID_REQUEST: invalid payment method';
    end if;
    if pm.currency is null or pm.currency not in ('USD', 'KHR') then
      raise exception 'INVALID_REQUEST: invalid payment currency';
    end if;
    v_cur := pm.currency::public.currency_code;
    if pm.amount is null or pm.amount <= 0 or pm.amount > 1000000000000
       or pm.amount <> round(pm.amount, case when v_cur = 'KHR' then 0 else 2 end) then
      raise exception 'INVALID_AMOUNT: invalid payment amount';
    end if;

    v_conv := public.convert_amount(pm.amount, v_cur, p_currency, v_rate);
    if v_conv <= 0 then raise exception 'INVALID_AMOUNT: payment is too small'; end if;
    if v_remaining <= 0 then
      raise exception 'PAYMENT_NOT_NEEDED: the invoice is already fully paid';
    end if;
    if pm.method <> 'cash' and v_conv > v_remaining then
      raise exception 'OVERPAYMENT: only cash can be more than the amount due';
    end if;

    v_conv_sum  := v_conv_sum + v_conv;
    v_applied   := least(v_conv, v_remaining);
    v_remaining := v_remaining - v_applied;
    v_used      := v_used + v_applied;

    insert into public.payments
      (sale_id, method, currency, amount, exchange_rate, amount_applied, created_by)
    values
      (v_sale_id, pm.method, v_cur, pm.amount, v_rate, v_applied, auth.uid());
  end loop;

  if v_remaining > 0 and p_customer_id is null then
    raise exception 'CUSTOMER_REQUIRED_FOR_CREDIT: walk-in customers must pay in full';
  end if;

  v_paid := v_total - v_remaining;
  v_change_inv := v_conv_sum - v_used;
  if v_change_inv > 0 then
    v_change_cur := coalesce(p_change_currency, p_currency);
    v_change := public.convert_amount(v_change_inv, p_currency, v_change_cur, v_rate);
    if v_change_cur = 'KHR' then
      v_change := round(v_change / 100) * 100;
    end if;
    if v_change <= 0 then
      v_change := 0;
      v_change_cur := null;
    end if;
  end if;

  v_status := case when v_remaining <= 0 then 'paid'
                   when v_paid > 0 then 'partial'
                   else 'unpaid' end;

  update public.sales
     set subtotal = v_subtotal, discount_amount = v_discount,
         total_amount = v_total, total_usd = v_total_usd,
         paid_amount = v_paid, payment_status = v_status,
         change_amount = v_change, change_currency = v_change_cur
   where id = v_sale_id;

  return public.sale_result(v_sale_id, false);
end $$;

create function public.add_sale_payment(
  p_sale_id  uuid,
  p_amount   numeric,
  p_currency public.currency_code,
  p_method   text,
  p_note     text default null
) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_s      public.sales%rowtype;
  v_rate   numeric(12,2);
  v_conv   numeric;
  v_paid   numeric;
  v_status public.payment_status;
begin
  if not public.is_staff_up() then
    raise exception 'NO_PERMISSION: your role cannot record payments';
  end if;
  if p_method is null or p_method not in ('cash', 'bank', 'other') then
    raise exception 'INVALID_REQUEST: invalid payment method';
  end if;
  if p_currency is null then raise exception 'INVALID_REQUEST: currency required'; end if;

  select * into v_s from public.sales where id = p_sale_id for update;
  if not found then raise exception 'SALE_NOT_FOUND: sale does not exist'; end if;
  if v_s.status <> 'completed' then
    raise exception 'SALE_VOID: cannot pay a voided sale';
  end if;

  if p_amount is null or p_amount <= 0 or p_amount > 1000000000000
     or p_amount <> round(p_amount, case when p_currency = 'KHR' then 0 else 2 end) then
    raise exception 'INVALID_AMOUNT: invalid payment amount';
  end if;

  v_rate := public.get_current_rate();
  if v_rate is null then
    raise exception 'EXCHANGE_RATE_MISSING: no exchange rate has been set';
  end if;

  v_conv := public.convert_amount(p_amount, p_currency, v_s.currency, v_rate);
  if v_conv <= 0 then raise exception 'INVALID_AMOUNT: payment is too small'; end if;
  if v_s.paid_amount + v_conv > v_s.total_amount then
    raise exception 'OVERPAYMENT: payment is more than the balance';
  end if;

  v_paid   := v_s.paid_amount + v_conv;
  v_status := case when v_paid >= v_s.total_amount then 'paid' else 'partial' end;

  insert into public.payments
    (sale_id, method, currency, amount, exchange_rate, amount_applied, note, created_by)
  values
    (p_sale_id, p_method, p_currency, p_amount, v_rate, v_conv,
     nullif(btrim(coalesce(p_note, '')), ''), auth.uid());

  update public.sales set paid_amount = v_paid, payment_status = v_status where id = p_sale_id;

  return public.sale_result(p_sale_id, false);
end $$;

revoke all on function public.convert_amount(numeric, public.currency_code, public.currency_code, numeric)
  from public, anon, authenticated;
revoke all on function public.sale_result(uuid, boolean) from public, anon, authenticated;

revoke all on function public.create_sale(
  uuid, public.currency_code, text, numeric, jsonb, public.currency_code, text, jsonb, uuid
) from public, anon;
grant execute on function public.create_sale(
  uuid, public.currency_code, text, numeric, jsonb, public.currency_code, text, jsonb, uuid
) to authenticated;

revoke all on function public.add_sale_payment(uuid, numeric, public.currency_code, text, text)
  from public, anon;
grant execute on function public.add_sale_payment(uuid, numeric, public.currency_code, text, text)
  to authenticated;
