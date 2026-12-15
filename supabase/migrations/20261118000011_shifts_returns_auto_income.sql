-- =====================================================================
-- 6D & 6E-2: Shifts (optional), Sale Void & Returns, Auto-post Income
-- =====================================================================

-- ---------------------------------------------------------------------
-- 1. Shifts (optional for cashiers)
-- ---------------------------------------------------------------------
create type public.shift_status as enum ('open', 'closed');

create table public.shifts (
  id           uuid primary key default gen_random_uuid(),
  cashier_id   uuid not null default auth.uid() references public.profiles (id),
  status       public.shift_status not null default 'open',
  opened_at    timestamptz not null default now(),
  closed_at    timestamptz,
  opening_usd  numeric(18,2) not null default 0 check (opening_usd >= 0),
  opening_khr  numeric(18,2) not null default 0 check (opening_khr >= 0 and opening_khr = round(opening_khr)),
  expected_usd numeric(18,2),
  expected_khr numeric(18,2),
  counted_usd  numeric(18,2) check (counted_usd is null or counted_usd >= 0),
  counted_khr  numeric(18,2) check (counted_khr is null or (counted_khr >= 0 and counted_khr = round(counted_khr))),
  diff_usd     numeric(18,2),
  diff_khr     numeric(18,2),
  note         text
);

create unique index shifts_one_open_per_cashier
  on public.shifts (cashier_id) where status = 'open';
create index shifts_opened_idx on public.shifts (opened_at desc);

create view public.v_shifts with (security_invoker = true) as
select
  sh.*,
  public.profile_display_name(sh.cashier_id) as cashier_name
from public.shifts sh;

revoke all on public.shifts, public.v_shifts from anon, authenticated;
grant select on public.shifts, public.v_shifts to authenticated;

alter table public.shifts enable row level security;
create policy shifts_select on public.shifts for select to authenticated
  using ((select public.is_manager_up()) or cashier_id = (select auth.uid()));

create function public.open_shift(
  p_opening_usd numeric,
  p_opening_khr numeric,
  p_note        text default null
) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_usd  numeric := coalesce(p_opening_usd, 0);
  v_khr  numeric := coalesce(p_opening_khr, 0);
  v_note text := nullif(btrim(coalesce(p_note, '')), '');
  v_id   uuid;
begin
  if not public.is_staff_up() then
    raise exception 'NO_PERMISSION: your role cannot open shifts';
  end if;
  if exists (select 1 from public.shifts where cashier_id = auth.uid() and status = 'open') then
    raise exception 'SHIFT_ALREADY_OPEN: you already have an open shift';
  end if;
  if v_usd < 0 or v_usd <> round(v_usd, 2) or v_khr < 0 or v_khr <> round(v_khr, 0) then
    raise exception 'INVALID_AMOUNT: invalid opening float';
  end if;
  if v_note is not null and length(v_note) > 500 then
    raise exception 'NOTE_TOO_LONG: note is limited to 500 characters';
  end if;

  insert into public.shifts (cashier_id, opening_usd, opening_khr, note)
  values (auth.uid(), v_usd, v_khr, v_note)
  returning id into v_id;

  return jsonb_build_object('id', v_id);
end $$;

create function public.close_shift(
  p_counted_usd numeric,
  p_counted_khr numeric,
  p_note        text default null
) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_sh       public.shifts%rowtype;
  v_cnt_usd  numeric := coalesce(p_counted_usd, 0);
  v_cnt_khr  numeric := coalesce(p_counted_khr, 0);
  v_note     text := nullif(btrim(coalesce(p_note, '')), '');
  v_now      timestamptz := now();
  v_sales_usd numeric := 0;
  v_sales_khr numeric := 0;
  v_chg_usd  numeric := 0;
  v_chg_khr  numeric := 0;
  v_inc_usd  numeric := 0;
  v_inc_khr  numeric := 0;
  v_exp_usd  numeric := 0;
  v_exp_khr  numeric := 0;
  v_exp_tot_usd numeric;
  v_exp_tot_khr numeric;
begin
  if not public.is_staff_up() then
    raise exception 'NO_PERMISSION: your role cannot close shifts';
  end if;

  select * into v_sh from public.shifts
   where cashier_id = auth.uid() and status = 'open' for update;
  if not found then
    raise exception 'NO_OPEN_SHIFT: you do not have an open shift';
  end if;
  if v_cnt_usd < 0 or v_cnt_usd <> round(v_cnt_usd, 2)
     or v_cnt_khr < 0 or v_cnt_khr <> round(v_cnt_khr, 0) then
    raise exception 'INVALID_AMOUNT: invalid counted cash';
  end if;

  -- Cash payments received on completed sales by this cashier during shift
  select
    coalesce(sum(p.amount) filter (where p.currency = 'USD'), 0),
    coalesce(sum(p.amount) filter (where p.currency = 'KHR'), 0)
  into v_sales_usd, v_sales_khr
  from public.payments p
  join public.sales s on s.id = p.sale_id
  where p.created_by = auth.uid()
    and p.method = 'cash'
    and s.status = 'completed'
    and p.paid_at >= v_sh.opened_at
    and p.paid_at <= v_now;

  -- Change given in cash on sales created by this cashier during shift
  select
    coalesce(sum(s.change_amount) filter (where s.change_currency = 'USD'), 0),
    coalesce(sum(s.change_amount) filter (where s.change_currency = 'KHR'), 0)
  into v_chg_usd, v_chg_khr
  from public.sales s
  where s.created_by = auth.uid()
    and s.status = 'completed'
    and s.created_at >= v_sh.opened_at
    and s.created_at <= v_now;

  -- Manual cash income entries by this cashier during shift
  select
    coalesce(sum(ie.cash_in) filter (where ie.currency = 'USD'), 0),
    coalesce(sum(ie.cash_in) filter (where ie.currency = 'KHR'), 0)
  into v_inc_usd, v_inc_khr
  from public.income_entries ie
  where ie.created_by = auth.uid()
    and ie.sale_id is null
    and ie.status = 'completed'
    and ie.mode = 'cash'
    and ie.created_at >= v_sh.opened_at
    and ie.created_at <= v_now;

  -- Cash expense entries (net out - in) by this cashier during shift
  select
    coalesce(sum(ee.cash_out - ee.cash_in) filter (where ee.currency = 'USD'), 0),
    coalesce(sum(ee.cash_out - ee.cash_in) filter (where ee.currency = 'KHR'), 0)
  into v_exp_usd, v_exp_khr
  from public.expense_entries ee
  where ee.created_by = auth.uid()
    and ee.status = 'completed'
    and ee.mode = 'cash'
    and ee.created_at >= v_sh.opened_at
    and ee.created_at <= v_now;

  v_exp_tot_usd := round(v_sh.opening_usd + v_sales_usd - v_chg_usd + v_inc_usd - v_exp_usd, 2);
  v_exp_tot_khr := round(v_sh.opening_khr + v_sales_khr - v_chg_khr + v_inc_khr - v_exp_khr, 0);

  update public.shifts
     set status       = 'closed',
         closed_at    = v_now,
         expected_usd = v_exp_tot_usd,
         expected_khr = v_exp_tot_khr,
         counted_usd  = v_cnt_usd,
         counted_khr  = v_cnt_khr,
         diff_usd     = round(v_cnt_usd - v_exp_tot_usd, 2),
         diff_khr     = round(v_cnt_khr - v_exp_tot_khr, 0),
         note         = coalesce(v_note, v_sh.note)
   where id = v_sh.id;

  return jsonb_build_object(
    'id', v_sh.id,
    'expected_usd', v_exp_tot_usd,
    'expected_khr', v_exp_tot_khr,
    'counted_usd', v_cnt_usd,
    'counted_khr', v_cnt_khr,
    'diff_usd', round(v_cnt_usd - v_exp_tot_usd, 2),
    'diff_khr', round(v_cnt_khr - v_exp_tot_khr, 0)
  );
end $$;

-- ---------------------------------------------------------------------
-- 2. Auto-post sales to income_entries (6E-2)
-- ---------------------------------------------------------------------
create function public.post_sale_income(
  p_sale_id     uuid,
  p_paid_amount numeric,
  p_mode        public.cashbook_mode default 'cash'
) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_s         public.sales%rowtype;
  v_scale     integer;
  v_acct      public.cashbook_account;
  v_sum_lines numeric;
  v_alloc_sum numeric := 0;
  v_share     numeric;
  v_share_usd numeric(18,4);
  v_rows      integer;
  v_idx       integer := 0;
  g           record;
begin
  if p_paid_amount is null or p_paid_amount <= 0 then return; end if;

  select * into v_s from public.sales where id = p_sale_id;
  if not found or v_s.status <> 'completed' then return; end if;

  v_scale := case when v_s.currency = 'KHR' then 0 else 2 end;
  v_acct  := case
    when p_mode = 'transfer' then 'aba_bank'::public.cashbook_account
    when v_s.currency = 'KHR' then 'cash_khr'::public.cashbook_account
    else 'cash_usd'::public.cashbook_account
  end;

  select coalesce(sum(line_total), 0), count(distinct income_code)
    into v_sum_lines, v_rows
    from public.sale_items
   where sale_id = p_sale_id and income_code is not null;

  if v_sum_lines <= 0 or v_rows = 0 then return; end if;

  for g in
    select income_code, sum(line_total) as code_total
      from public.sale_items
     where sale_id = p_sale_id and income_code is not null
     group by income_code
     order by income_code
  loop
    v_idx := v_idx + 1;
    if v_idx = v_rows then
      v_share := round(p_paid_amount - v_alloc_sum, v_scale);
    else
      v_share := round(p_paid_amount * (g.code_total / v_sum_lines), v_scale);
      v_alloc_sum := v_alloc_sum + v_share;
    end if;

    if v_share > 0 then
      v_share_usd := case
        when v_s.currency = 'USD' then v_share
        else round(v_share / v_s.exchange_rate, 4)
      end;
      insert into public.income_entries (
        entry_date, type_account, code_invoice, income_code, noted,
        cash_in, currency, exchange_rate, cash_in_usd, mode, sale_id, created_by
      ) values (
        v_s.sale_date, v_acct, v_s.sale_no, g.income_code,
        'Auto-posted from sale ' || v_s.sale_no,
        v_share, v_s.currency, v_s.exchange_rate, v_share_usd, p_mode,
        p_sale_id, coalesce(auth.uid(), v_s.created_by)
      );
    end if;
  end loop;
end $$;

-- Hook create_sale to auto-post paid amount into income_entries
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

    if pm.method = 'bank' then
      v_mode := 'transfer'::public.cashbook_mode;
    end if;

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

  perform public.post_sale_income(v_sale_id, v_paid, v_mode);

  return public.sale_result(v_sale_id, false);
end $$;

create or replace function public.add_sale_payment(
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
  v_mode   public.cashbook_mode;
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

  v_mode := case when p_method = 'bank' then 'transfer'::public.cashbook_mode else 'cash'::public.cashbook_mode end;
  perform public.post_sale_income(p_sale_id, v_conv, v_mode);

  return public.sale_result(p_sale_id, false);
end $$;

-- ---------------------------------------------------------------------
-- 3. Void Sale (manager/admin only, restores stock, serials, & income)
-- ---------------------------------------------------------------------
create function public.void_sale(
  p_sale_id uuid,
  p_reason  text
) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_reason text := nullif(btrim(coalesce(p_reason, '')), '');
  v_s      public.sales%rowtype;
  it       record;
begin
  if not public.is_manager_up() then
    raise exception 'NO_PERMISSION: only managers or admins can void sales';
  end if;
  if v_reason is null or length(v_reason) > 500 then
    raise exception 'VOID_REASON_REQUIRED: a void reason is required (max 500 characters)';
  end if;

  select * into v_s from public.sales where id = p_sale_id for update;
  if not found then
    raise exception 'SALE_NOT_FOUND: sale does not exist';
  end if;
  if v_s.status = 'void' then
    raise exception 'ALREADY_VOID: sale is already voided';
  end if;

  for it in
    select si.id as sale_item_id, si.product_id, si.quantity, p.item_type,
           coalesce(sic.unit_cost_usd, 0) as unit_cost_usd
      from public.sale_items si
      join public.products p on p.id = si.product_id
      left join public.sale_item_costs sic on sic.sale_item_id = si.id
     where si.sale_id = p_sale_id
     order by si.product_id
  loop
    if it.item_type = 'product' then
      perform 1 from public.stock_levels where product_id = it.product_id for update;
      insert into public.stock_movements
        (product_id, movement_type, quantity_change, unit_cost_usd,
         reference_type, reference_id, reason, note, created_by)
      values
        (it.product_id, 'sale_return_in', it.quantity, it.unit_cost_usd,
         'sale_void', p_sale_id, 'correction', v_reason, auth.uid());
    end if;

    update public.serial_numbers
       set status = 'in_stock', sale_item_id = null
     where sale_item_id = it.sale_item_id and status = 'sold';
  end loop;

  update public.sales
     set status = 'void',
         voided_at = now(),
         voided_by = auth.uid(),
         void_reason = v_reason
   where id = p_sale_id;

  update public.income_entries
     set status = 'void',
         voided_at = now(),
         voided_by = auth.uid(),
         void_reason = v_reason
   where sale_id = p_sale_id and status = 'completed';
end $$;

-- ---------------------------------------------------------------------
-- 4. Sale Returns (manager/admin approval/execution, restocks items)
-- ---------------------------------------------------------------------
create table public.sale_returns (
  id              uuid primary key default gen_random_uuid(),
  sale_id         uuid not null references public.sales (id) on delete restrict,
  return_date     date not null default ((now() at time zone 'Asia/Phnom_Penh')::date),
  reason          text not null,
  approved_by     uuid not null default auth.uid() references public.profiles (id),
  created_at      timestamptz not null default now(),
  idempotency_key uuid
);

create unique index sale_returns_idempotency_unique
  on public.sale_returns (idempotency_key) where idempotency_key is not null;

create table public.sale_return_items (
  id             uuid primary key default gen_random_uuid(),
  return_id      uuid not null references public.sale_returns (id) on delete cascade,
  sale_item_id   uuid not null references public.sale_items (id) on delete restrict,
  quantity       integer not null check (quantity > 0)
);

revoke all on public.sale_returns, public.sale_return_items from anon, authenticated;
grant select on public.sale_returns, public.sale_return_items to authenticated;

alter table public.sale_returns      enable row level security;
alter table public.sale_return_items enable row level security;

create policy sale_returns_select on public.sale_returns for select to authenticated
  using ((select public.is_active_user()));
create policy sale_return_items_select on public.sale_return_items for select to authenticated
  using ((select public.is_active_user()));

create function public.create_sale_return(
  p_sale_id         uuid,
  p_items           jsonb,
  p_reason          text,
  p_idempotency_key uuid
) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_reason    text := nullif(btrim(coalesce(p_reason, '')), '');
  v_s         public.sales%rowtype;
  v_existing  record;
  v_return_id uuid;
  v_si        record;
  v_ret_prev  integer;
  v_serials   text[];
  v_updated   integer;
  it          record;
begin
  if not public.is_manager_up() then
    raise exception 'NO_PERMISSION: only managers or admins can process returns';
  end if;
  if p_idempotency_key is null then
    raise exception 'INVALID_REQUEST: missing request key';
  end if;
  select id into v_existing from public.sale_returns where idempotency_key = p_idempotency_key;
  if found then
    return jsonb_build_object('id', v_existing.id, 'duplicate', true);
  end if;

  if v_reason is null or length(v_reason) > 500 then
    raise exception 'VOID_REASON_REQUIRED: a return reason is required (max 500 characters)';
  end if;

  select * into v_s from public.sales where id = p_sale_id for update;
  if not found then raise exception 'SALE_NOT_FOUND: sale does not exist'; end if;
  if v_s.status <> 'completed' then
    raise exception 'SALE_VOID: cannot return items from a voided sale';
  end if;

  if p_items is null or jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) < 1 then
    raise exception 'INVALID_ITEMS: select at least one item to return';
  end if;

  insert into public.sale_returns (sale_id, reason, approved_by, idempotency_key)
  values (p_sale_id, v_reason, auth.uid(), p_idempotency_key)
  returning id into v_return_id;

  for it in
    select * from jsonb_to_recordset(p_items)
      as x(sale_item_id uuid, quantity integer, serials jsonb)
  loop
    select si.id, si.product_id, si.quantity, p.item_type, p.track_serial,
           coalesce(sic.unit_cost_usd, 0) as unit_cost_usd
      into v_si
      from public.sale_items si
      join public.products p on p.id = si.product_id
      left join public.sale_item_costs sic on sic.sale_item_id = si.id
     where si.id = it.sale_item_id and si.sale_id = p_sale_id;
    if not found then
      raise exception 'INVALID_ITEMS: sale item not found on this sale';
    end if;

    select coalesce(sum(sri.quantity), 0) into v_ret_prev
      from public.sale_return_items sri where sri.sale_item_id = it.sale_item_id;

    if it.quantity is null or it.quantity < 1 or it.quantity > (v_si.quantity - v_ret_prev) then
      raise exception 'INVALID_AMOUNT: return quantity exceeds remaining sold quantity';
    end if;

    insert into public.sale_return_items (return_id, sale_item_id, quantity)
    values (v_return_id, it.sale_item_id, it.quantity);

    if v_si.item_type = 'product' then
      perform 1 from public.stock_levels where product_id = v_si.product_id for update;
      insert into public.stock_movements
        (product_id, movement_type, quantity_change, unit_cost_usd,
         reference_type, reference_id, reason, note, created_by)
      values
        (v_si.product_id, 'sale_return_in', it.quantity, v_si.unit_cost_usd,
         'sale_return', v_return_id, 'correction', v_reason, auth.uid());

      if v_si.track_serial then
        if it.serials is null or jsonb_typeof(it.serials) <> 'array' then
          raise exception 'SERIAL_COUNT_MISMATCH: serial numbers are required for return';
        end if;
        select array_agg(upper(btrim(s))) into v_serials
          from jsonb_array_elements_text(it.serials) as s where btrim(s) <> '';
        if coalesce(cardinality(v_serials), 0) <> it.quantity then
          raise exception 'SERIAL_COUNT_MISMATCH: serial count must match return quantity';
        end if;
        update public.serial_numbers
           set status = 'in_stock', sale_item_id = null
         where sale_item_id = it.sale_item_id
           and serial_number = any (v_serials)
           and status = 'sold';
        get diagnostics v_updated = row_count;
        if v_updated <> it.quantity then
          raise exception 'SERIAL_NOT_AVAILABLE: selected serials were not sold on this line';
        end if;
      end if;
    end if;
  end loop;

  return jsonb_build_object('id', v_return_id, 'duplicate', false);
end $$;

revoke all on function public.post_sale_income(uuid, numeric, public.cashbook_mode)
  from public, anon, authenticated;

grant execute on function
  public.open_shift(numeric, numeric, text),
  public.close_shift(numeric, numeric, text),
  public.void_sale(uuid, text),
  public.create_sale_return(uuid, jsonb, text, uuid)
to authenticated;

notify pgrst, 'reload schema';
