-- Migration 14:
-- 1. Expense Sheet: auto-approve entries (no "Who approval" needed).
-- 2. Stock Out: require Manager/Admin "Who approval" via stock_out_requests.
-- 3. POS Cashier: allow cashiers to enter custom prices for CCTV Package (income_code = '0001').

-- =====================================================================
-- 1. EXPENSE SHEET AUTO-APPROVAL
-- =====================================================================
alter table public.expense_entries
  drop constraint if exists expense_entries_approval_fields;

alter table public.expense_entries
  add constraint expense_entries_approval_fields check (
    (approval_status = 'pending' and approved_by is null and approved_at is null)
    or (approval_status = 'approved' and approved_by is not null and approved_at is not null)
  );

update public.expense_entries
   set approval_status = 'approved',
       approved_by     = coalesce(approved_by, created_by),
       approved_at     = coalesce(approved_at, created_at, now())
 where approval_status = 'pending';

create or replace function public.add_expense_entry(
  p_entry_date      date,
  p_type_account    public.cashbook_account,
  p_code_invoice    text,
  p_expense_code    text,
  p_noted           text,
  p_cash_in         numeric,
  p_cash_out        numeric,
  p_currency        public.currency_code,
  p_mode            public.cashbook_mode,
  p_payee_payer     text,
  p_idempotency_key uuid
) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_today      date := (now() at time zone 'Asia/Phnom_Penh')::date;
  v_date       date := coalesce(p_entry_date, (now() at time zone 'Asia/Phnom_Penh')::date);
  v_invoice    text := nullif(btrim(coalesce(p_code_invoice, '')), '');
  v_noted      text := nullif(btrim(coalesce(p_noted, '')), '');
  v_payee      text := nullif(btrim(coalesce(p_payee_payer, '')), '');
  v_in         numeric := coalesce(p_cash_in, 0);
  v_out        numeric := coalesce(p_cash_out, 0);
  v_scale      integer;
  v_rate       numeric(12,2);
  v_in_usd     numeric(18,4);
  v_out_usd    numeric(18,4);
  v_existing   record;
  v_code_rec   record;
  v_id         uuid;
begin
  if not public.is_staff_up() then
    raise exception 'NO_PERMISSION: your role cannot record expense entries';
  end if;
  if p_idempotency_key is null then
    raise exception 'INVALID_REQUEST: missing request key';
  end if;

  select id, created_by into v_existing
    from public.expense_entries where idempotency_key = p_idempotency_key;
  if found then
    if v_existing.created_by is distinct from auth.uid() then
      raise exception 'INVALID_REQUEST: request key already used';
    end if;
    return jsonb_build_object('id', v_existing.id, 'duplicate', true);
  end if;

  if p_type_account is null then raise exception 'INVALID_REQUEST: account type required'; end if;
  if p_currency is null then raise exception 'INVALID_REQUEST: currency required'; end if;
  if p_mode is null then raise exception 'INVALID_REQUEST: payment mode required'; end if;
  if v_date > v_today then raise exception 'INVALID_DATE: entry date cannot be in the future'; end if;
  if v_invoice is not null and length(v_invoice) > 100 then
    raise exception 'INVALID_REQUEST: invoice code is too long';
  end if;
  if v_noted is not null and length(v_noted) > 500 then
    raise exception 'NOTE_TOO_LONG: note is limited to 500 characters';
  end if;
  if v_payee is not null and length(v_payee) > 200 then
    raise exception 'INVALID_REQUEST: payee/payer is too long';
  end if;

  select code, admin_only, petty_cash, is_active into v_code_rec
    from public.expense_codes where code = p_expense_code;
  if not found or not v_code_rec.is_active then
    raise exception 'INVALID_CODE: expense code not found or inactive';
  end if;
  if not public.is_manager_up() and not v_code_rec.petty_cash then
    raise exception 'NO_PERMISSION: staff can only record petty-cash expense codes';
  end if;

  v_scale := case when p_currency = 'KHR' then 0 else 2 end;
  if v_in < 0 or v_out < 0 or (v_in = 0 and v_out = 0)
     or v_in > 1000000000 or v_out > 1000000000
     or v_in <> round(v_in, v_scale) or v_out <> round(v_out, v_scale) then
    raise exception 'INVALID_AMOUNT: invalid cash in/out amount';
  end if;

  v_rate := public.get_current_rate();
  if v_rate is null then
    raise exception 'EXCHANGE_RATE_MISSING: no exchange rate has been set';
  end if;

  v_in_usd  := case when p_currency = 'USD' then v_in  else round(v_in / v_rate, 4) end;
  v_out_usd := case when p_currency = 'USD' then v_out else round(v_out / v_rate, 4) end;

  insert into public.expense_entries (
    entry_date, type_account, code_invoice, expense_code, noted,
    cash_in, cash_out, currency, exchange_rate, cash_in_usd, cash_out_usd,
    mode, payee_payer, created_by, idempotency_key,
    approval_status, approved_by, approved_at
  ) values (
    v_date, p_type_account, v_invoice, p_expense_code, v_noted,
    v_in, v_out, p_currency, v_rate, v_in_usd, v_out_usd,
    p_mode, v_payee, auth.uid(), p_idempotency_key,
    'approved', auth.uid(), now()
  ) returning id into v_id;

  return jsonb_build_object('id', v_id, 'duplicate', false);
end $$;

-- =====================================================================
-- 2. STOCK OUT APPROVAL WORKFLOW
-- =====================================================================
alter table public.stock_movements
  add column if not exists approved_by uuid references public.profiles (id);

grant select (approved_by) on public.stock_movements to authenticated;

create table if not exists public.stock_out_requests (
  id               uuid primary key default gen_random_uuid(),
  product_id       uuid not null references public.products (id),
  quantity         integer not null check (quantity > 0),
  reason           text not null,
  serials          text[],
  note             text,
  status           text not null default 'pending' check (status in ('pending', 'approved', 'rejected')),
  requested_by     uuid not null default auth.uid() references public.profiles (id),
  requested_at     timestamptz not null default now(),
  approved_by      uuid references public.profiles (id),
  approved_at      timestamptz,
  rejection_reason text,
  movement_id      uuid references public.stock_movements (id)
);

revoke all on public.stock_out_requests from anon, authenticated;
grant select on public.stock_out_requests to authenticated;

alter table public.stock_out_requests enable row level security;

drop policy if exists stock_out_requests_select on public.stock_out_requests;
create policy stock_out_requests_select on public.stock_out_requests
  for select to authenticated
  using ((select public.is_active_user()));

create or replace view public.v_stock_out_requests
with (security_invoker = true) as
select
  r.id,
  r.product_id,
  p.sku,
  p.name as product_name,
  p.name_km as product_name_km,
  p.unit,
  p.track_serial,
  r.quantity,
  r.reason,
  r.serials,
  r.note,
  r.status,
  r.requested_by,
  public.profile_display_name(r.requested_by) as requested_by_name,
  r.requested_at,
  r.approved_by,
  public.profile_display_name(r.approved_by) as approved_by_name,
  r.approved_at,
  r.rejection_reason,
  r.movement_id
from public.stock_out_requests r
join public.products p on p.id = r.product_id;

grant select on public.v_stock_out_requests to authenticated;

create or replace function public.request_stock_out(
  p_product_id uuid,
  p_quantity   integer,
  p_reason     text,
  p_serials    text[] default null,
  p_note       text   default null
) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_track   boolean;
  v_type    public.item_type;
  v_active  boolean;
  v_on_hand integer;
  v_note    text := nullif(btrim(coalesce(p_note, '')), '');
  v_serials text[];
  v_count   integer;
  v_avail   integer;
  v_req_id  uuid;
begin
  if not public.is_staff_up() then
    raise exception 'NO_PERMISSION: your role cannot request stock out';
  end if;
  if p_quantity is null or p_quantity < 1 or p_quantity > 100000 then
    raise exception 'INVALID_QUANTITY: quantity must be between 1 and 100,000';
  end if;
  if v_note is not null and length(v_note) > 500 then
    raise exception 'NOTE_TOO_LONG: note is limited to 500 characters';
  end if;

  select item_type, track_serial, is_active
    into v_type, v_track, v_active
    from public.products
   where id = p_product_id;
  if not found then
    raise exception 'PRODUCT_NOT_FOUND: product does not exist';
  end if;
  if not v_active then
    raise exception 'PRODUCT_INACTIVE: product is inactive';
  end if;
  if v_type <> 'product' then
    raise exception 'SERVICE_NO_STOCK: services do not have stock';
  end if;

  if p_reason is null or p_reason not in
     ('damaged', 'lost', 'returned_to_supplier', 'correction', 'other') then
    raise exception 'INVALID_REASON: invalid reason for stock out';
  end if;
  if v_track and p_reason not in ('damaged', 'returned_to_supplier') then
    raise exception 'INVALID_REASON: serial products can only be written off as damaged or returned';
  end if;

  select quantity_on_hand into v_on_hand
    from public.stock_levels
   where product_id = p_product_id;
  if coalesce(v_on_hand, 0) < p_quantity then
    raise exception 'INSUFFICIENT_STOCK: only % in stock', coalesce(v_on_hand, 0);
  end if;

  if v_track then
    select array_agg(upper(btrim(s))) into v_serials
      from unnest(coalesce(p_serials, '{}'::text[])) as s
     where btrim(s) <> '';
    v_count := coalesce(cardinality(v_serials), 0);

    if v_count <> (select count(distinct x) from unnest(v_serials) as x) then
      raise exception 'DUPLICATE_SERIAL_INPUT: the same serial number was entered twice';
    end if;
    if v_count <> p_quantity then
      raise exception 'SERIAL_COUNT_MISMATCH: % serial numbers for quantity %', v_count, p_quantity;
    end if;
    if exists (select 1 from unnest(v_serials) as x where length(x) > 100) then
      raise exception 'SERIAL_TOO_LONG: serial numbers are limited to 100 characters';
    end if;

    select count(*) into v_avail
      from public.serial_numbers
     where product_id = p_product_id
       and serial_number = any (v_serials)
       and status = 'in_stock';
    if v_avail <> p_quantity then
      raise exception 'SERIAL_NOT_AVAILABLE: some serial numbers are not in stock';
    end if;
  elsif p_serials is not null and cardinality(p_serials) > 0 then
    raise exception 'SERIAL_NOT_ALLOWED: this product does not track serial numbers';
  end if;

  insert into public.stock_out_requests (
    product_id, quantity, reason, serials, note, status, requested_by
  ) values (
    p_product_id, p_quantity, p_reason, v_serials, v_note, 'pending', auth.uid()
  ) returning id into v_req_id;

  return jsonb_build_object('id', v_req_id, 'status', 'pending');
end $$;

create or replace function public.approve_stock_out(
  p_request_id uuid
) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_req        public.stock_out_requests%rowtype;
  v_track      boolean;
  v_on_hand    integer;
  v_new_status public.serial_status;
  v_updated    integer;
  v_move_id    uuid;
  v_balance    integer;
begin
  if not public.is_manager_up() then
    raise exception 'NO_PERMISSION: only managers or admins can approve stock out';
  end if;

  select * into v_req
    from public.stock_out_requests
   where id = p_request_id
   for update;
  if not found then
    raise exception 'NOT_FOUND: stock out request not found';
  end if;
  if v_req.status <> 'pending' then
    raise exception 'ALREADY_PROCESSED: stock out request has already been processed';
  end if;

  select track_serial into v_track
    from public.products
   where id = v_req.product_id;

  select quantity_on_hand into v_on_hand
    from public.stock_levels
   where product_id = v_req.product_id
   for update;
  if coalesce(v_on_hand, 0) < v_req.quantity then
    raise exception 'INSUFFICIENT_STOCK: only % in stock', coalesce(v_on_hand, 0);
  end if;

  if v_track then
    v_new_status := case v_req.reason
      when 'damaged' then 'damaged'::public.serial_status
      else 'returned_to_supplier'::public.serial_status
    end;
    update public.serial_numbers
       set status = v_new_status
     where product_id = v_req.product_id
       and serial_number = any (v_req.serials)
       and status = 'in_stock';
    get diagnostics v_updated = row_count;
    if v_updated <> v_req.quantity then
      raise exception 'SERIAL_NOT_AVAILABLE: some serial numbers are not in stock';
    end if;
  end if;

  insert into public.stock_movements (
    product_id, movement_type, quantity_change, unit_cost_usd,
    reference_type, reference_id, reason, note, created_by, approved_by
  ) values (
    v_req.product_id, 'adjustment_out', -v_req.quantity, null,
    'adjustment', p_request_id, v_req.reason, v_req.note, v_req.requested_by, auth.uid()
  ) returning id, balance_after into v_move_id, v_balance;

  update public.stock_out_requests
     set status      = 'approved',
         approved_by = auth.uid(),
         approved_at = now(),
         movement_id = v_move_id
   where id = p_request_id;

  return jsonb_build_object(
    'id', p_request_id,
    'status', 'approved',
    'movement_id', v_move_id,
    'balance_after', v_balance
  );
end $$;

create or replace function public.reject_stock_out(
  p_request_id uuid,
  p_reason     text default null
) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_req    public.stock_out_requests%rowtype;
  v_reason text := nullif(btrim(coalesce(p_reason, '')), '');
begin
  if not public.is_manager_up() then
    raise exception 'NO_PERMISSION: only managers or admins can reject stock out';
  end if;
  if v_reason is not null and length(v_reason) > 500 then
    raise exception 'NOTE_TOO_LONG: reason is limited to 500 characters';
  end if;

  select * into v_req
    from public.stock_out_requests
   where id = p_request_id
   for update;
  if not found then
    raise exception 'NOT_FOUND: stock out request not found';
  end if;
  if v_req.status <> 'pending' then
    raise exception 'ALREADY_PROCESSED: stock out request has already been processed';
  end if;

  update public.stock_out_requests
     set status           = 'rejected',
         approved_by      = auth.uid(),
         approved_at      = now(),
         rejection_reason = v_reason
   where id = p_request_id;

  return jsonb_build_object('id', p_request_id, 'status', 'rejected');
end $$;

grant execute on function
  public.request_stock_out(uuid, integer, text, text[], text),
  public.approve_stock_out(uuid),
  public.reject_stock_out(uuid, text)
to authenticated;

-- =====================================================================
-- 3. POS: ALLOW CUSTOM PRICE ENTRY FOR CCTV PACKAGE ('0001')
-- =====================================================================
create or replace function public.create_sale(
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
  v_usd_price numeric(18,2);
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
  v_mode      public.cashbook_mode := 'cash';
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
    select p.sku, p.item_type, p.track_serial, p.is_active,
           p.sale_price_usd, p.wholesale_price_usd, c.income_code
      into v_p
      from public.products p
      left join public.categories c on c.id = p.category_id
     where p.id = it.product_id;
    if not found then raise exception 'PRODUCT_NOT_FOUND: product does not exist'; end if;
    if not v_p.is_active then raise exception 'PRODUCT_INACTIVE: product is inactive'; end if;

    v_usd_price := case
      when v_type = 'wholesale' then coalesce(v_p.wholesale_price_usd, v_p.sale_price_usd)
      else v_p.sale_price_usd
    end;
    v_list := case when p_currency = 'USD' then v_usd_price
                   else round(v_usd_price * v_rate / 100) * 100 end;
    v_price := coalesce(it.unit_price, v_list);

    -- Allow staff/cashiers to enter custom prices for CCTV Package ('0001')
    if not v_manager and v_price <> v_list and coalesce(v_p.income_code, '') <> '0001' then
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
        (v_sale_id, pm.method::public.payment_method, pm.amount, v_cur, v_rate, v_applied, auth.uid());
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

  -- Auto-post paid amount into income_entries
  perform public.post_sale_income(v_sale_id, v_paid, v_mode);

  return public.sale_result(v_sale_id, false);
end $$;

notify pgrst, 'reload schema';
