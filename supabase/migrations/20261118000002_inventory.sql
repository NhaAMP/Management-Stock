-- =====================================================================
-- INVENTORY: stock levels, movements, purchases, sales, serials, payments
-- =====================================================================

create table public.stock_levels (
  product_id       uuid primary key references public.products (id) on delete cascade,
  quantity_on_hand integer not null default 0 check (quantity_on_hand >= 0),
  updated_at       timestamptz not null default now()
);

create table public.product_costs (
  product_id    uuid primary key references public.products (id) on delete cascade,
  avg_cost_usd  numeric(18,4) not null default 0 check (avg_cost_usd >= 0),
  last_cost_usd numeric(18,4) not null default 0 check (last_cost_usd >= 0),
  updated_at    timestamptz not null default now()
);

create function public.init_product_rows()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  insert into public.stock_levels (product_id) values (new.id);
  insert into public.product_costs (product_id) values (new.id);
  return new;
end $$;

create trigger products_init_rows
  after insert on public.products
  for each row execute function public.init_product_rows();

create function public.guard_stock_level_update()
returns trigger language plpgsql set search_path = '' as $$
begin
  if pg_trigger_depth() < 2 then
    raise exception 'DIRECT_STOCK_EDIT: stock changes only through stock movements';
  end if;
  return new;
end $$;

create trigger stock_levels_guard
  before update on public.stock_levels
  for each row execute function public.guard_stock_level_update();

create table public.stock_movements (
  id              uuid primary key default gen_random_uuid(),
  product_id      uuid not null references public.products (id) on delete restrict,
  movement_type   public.movement_type not null,
  quantity_change integer not null check (quantity_change <> 0),
  balance_after   integer,
  unit_cost_usd   numeric(18,4) check (unit_cost_usd >= 0),
  reference_type  text,
  reference_id    uuid,
  note            text,
  created_by      uuid default auth.uid() references public.profiles (id),
  created_at      timestamptz not null default now(),
  constraint movement_sign_matches_type check (
    (movement_type in ('opening', 'purchase_in', 'adjustment_in', 'sale_return_in')
       and quantity_change > 0)
    or
    (movement_type in ('sale_out', 'adjustment_out', 'purchase_return_out')
       and quantity_change < 0)
  )
);
create index stock_movements_product_idx on public.stock_movements (product_id, created_at desc);
create index stock_movements_ref_idx on public.stock_movements (reference_type, reference_id);

create function public.apply_stock_movement()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  v_balance integer;
begin
  update public.stock_levels
     set quantity_on_hand = quantity_on_hand + new.quantity_change,
         updated_at = now()
   where product_id = new.product_id
     and quantity_on_hand + new.quantity_change >= 0
  returning quantity_on_hand into v_balance;

  if not found then
    raise exception 'INSUFFICIENT_STOCK: product % cannot go below zero', new.product_id;
  end if;

  new.balance_after := v_balance;
  return new;
end $$;

create trigger stock_movements_apply
  before insert on public.stock_movements
  for each row execute function public.apply_stock_movement();

create function public.block_modification()
returns trigger language plpgsql set search_path = '' as $$
begin
  raise exception 'IMMUTABLE_RECORD: % on % is not allowed', tg_op, tg_table_name;
end $$;

create trigger stock_movements_immutable
  before update or delete on public.stock_movements
  for each row execute function public.block_modification();

create function public.guard_product_serial_flag()
returns trigger language plpgsql set search_path = '' as $$
begin
  if new.track_serial is distinct from old.track_serial
     and exists (select 1 from public.stock_movements where product_id = old.id) then
    raise exception 'TRACK_SERIAL_LOCKED: cannot change serial tracking after stock movements exist';
  end if;
  return new;
end $$;

create trigger products_guard_serial_flag
  before update on public.products
  for each row execute function public.guard_product_serial_flag();

create table public.document_counters (
  kind       text not null,
  year       integer not null,
  last_value integer not null default 0,
  primary key (kind, year)
);

create function public.next_document_number(p_kind text)
returns text language plpgsql security definer set search_path = '' as $$
declare
  v_year   integer := extract(year from (now() at time zone 'Asia/Phnom_Penh'))::integer;
  v_prefix text;
  v_value  integer;
begin
  v_prefix := case p_kind when 'sale' then 'INV' when 'purchase' then 'PO' end;
  if v_prefix is null then
    raise exception 'Unknown document kind: %', p_kind;
  end if;

  insert into public.document_counters (kind, year, last_value)
  values (p_kind, v_year, 1)
  on conflict (kind, year)
  do update set last_value = public.document_counters.last_value + 1
  returning last_value into v_value;

  return v_prefix || '-' || v_year || '-' || lpad(v_value::text, 6, '0');
end $$;

create table public.purchases (
  id              uuid primary key default gen_random_uuid(),
  purchase_no     text not null unique,
  supplier_id     uuid references public.suppliers (id) on delete restrict,
  purchase_date   date not null default current_date,
  currency        public.currency_code not null,
  exchange_rate   numeric(12,2) not null check (exchange_rate > 0),
  subtotal        numeric(18,2) not null check (subtotal >= 0),
  discount_amount numeric(18,2) not null default 0 check (discount_amount >= 0),
  total_amount    numeric(18,2) not null check (total_amount >= 0),
  total_usd       numeric(18,4) not null check (total_usd >= 0),
  paid_amount     numeric(18,2) not null default 0 check (paid_amount >= 0),
  payment_status  public.payment_status not null default 'unpaid',
  status          public.doc_status not null default 'completed',
  note            text,
  created_by      uuid default auth.uid() references public.profiles (id),
  created_at      timestamptz not null default now(),
  voided_at       timestamptz,
  voided_by       uuid references public.profiles (id),
  void_reason     text,
  constraint purchases_total_math check (total_amount = subtotal - discount_amount),
  constraint purchases_paid_limit check (paid_amount <= total_amount),
  constraint purchases_khr_whole check (
    currency = 'USD' or (
      subtotal = round(subtotal) and discount_amount = round(discount_amount)
      and total_amount = round(total_amount) and paid_amount = round(paid_amount)
    )
  )
);
create index purchases_date_idx on public.purchases (purchase_date desc);
create index purchases_supplier_idx on public.purchases (supplier_id);

create table public.purchase_items (
  id            uuid primary key default gen_random_uuid(),
  purchase_id   uuid not null references public.purchases (id) on delete cascade,
  product_id    uuid not null references public.products (id) on delete restrict,
  quantity      integer not null check (quantity > 0),
  unit_cost     numeric(18,2) not null check (unit_cost >= 0),
  unit_cost_usd numeric(18,4) not null check (unit_cost_usd >= 0),
  line_total    numeric(18,2) not null check (line_total >= 0)
);
create index purchase_items_purchase_idx on public.purchase_items (purchase_id);
create index purchase_items_product_idx on public.purchase_items (product_id);

create table public.sales (
  id              uuid primary key default gen_random_uuid(),
  sale_no         text not null unique,
  customer_id     uuid references public.customers (id) on delete restrict,
  sale_date       date not null default current_date,
  currency        public.currency_code not null,
  exchange_rate   numeric(12,2) not null check (exchange_rate > 0),
  subtotal        numeric(18,2) not null check (subtotal >= 0),
  discount_amount numeric(18,2) not null default 0 check (discount_amount >= 0),
  total_amount    numeric(18,2) not null check (total_amount >= 0),
  total_usd       numeric(18,4) not null check (total_usd >= 0),
  paid_amount     numeric(18,2) not null default 0 check (paid_amount >= 0),
  payment_status  public.payment_status not null default 'unpaid',
  status          public.doc_status not null default 'completed',
  note            text,
  created_by      uuid default auth.uid() references public.profiles (id),
  created_at      timestamptz not null default now(),
  voided_at       timestamptz,
  voided_by       uuid references public.profiles (id),
  void_reason     text,
  constraint sales_total_math check (total_amount = subtotal - discount_amount),
  constraint sales_paid_limit check (paid_amount <= total_amount),
  constraint sales_khr_whole check (
    currency = 'USD' or (
      subtotal = round(subtotal) and discount_amount = round(discount_amount)
      and total_amount = round(total_amount) and paid_amount = round(paid_amount)
    )
  )
);
create index sales_date_idx on public.sales (sale_date desc);
create index sales_customer_idx on public.sales (customer_id);

create table public.sale_items (
  id         uuid primary key default gen_random_uuid(),
  sale_id    uuid not null references public.sales (id) on delete cascade,
  product_id uuid not null references public.products (id) on delete restrict,
  quantity   integer not null check (quantity > 0),
  unit_price numeric(18,2) not null check (unit_price >= 0),
  line_total numeric(18,2) not null check (line_total >= 0)
);
create index sale_items_sale_idx on public.sale_items (sale_id);
create index sale_items_product_idx on public.sale_items (product_id);

create table public.sale_item_costs (
  sale_item_id  uuid primary key references public.sale_items (id) on delete cascade,
  unit_cost_usd numeric(18,4) not null check (unit_cost_usd >= 0)
);

create table public.serial_numbers (
  id               uuid primary key default gen_random_uuid(),
  product_id       uuid not null references public.products (id) on delete restrict,
  serial_number    text not null check (length(trim(serial_number)) > 0),
  status           public.serial_status not null default 'in_stock',
  purchase_item_id uuid references public.purchase_items (id) on delete restrict,
  sale_item_id     uuid references public.sale_items (id) on delete restrict,
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now(),
  constraint serial_unique_per_product unique (product_id, serial_number),
  constraint serial_sold_has_sale check ((status = 'sold') = (sale_item_id is not null))
);
create index serial_numbers_status_idx on public.serial_numbers (product_id, status);
create index serial_numbers_sale_item_idx on public.serial_numbers (sale_item_id);

create trigger serial_numbers_updated_at
  before update on public.serial_numbers
  for each row execute function public.set_updated_at();

create function public.check_serial_product()
returns trigger language plpgsql set search_path = '' as $$
begin
  if not exists (
    select 1 from public.products where id = new.product_id and track_serial
  ) then
    raise exception 'NOT_SERIAL_PRODUCT: this product does not track serial numbers';
  end if;
  return new;
end $$;

create trigger serial_numbers_check_product
  before insert on public.serial_numbers
  for each row execute function public.check_serial_product();

create table public.payments (
  id             uuid primary key default gen_random_uuid(),
  sale_id        uuid references public.sales (id) on delete restrict,
  purchase_id    uuid references public.purchases (id) on delete restrict,
  paid_at        timestamptz not null default now(),
  method         text not null default 'cash' check (method in ('cash', 'bank', 'other')),
  currency       public.currency_code not null,
  amount         numeric(18,2) not null check (amount > 0),
  exchange_rate  numeric(12,2) not null check (exchange_rate > 0),
  amount_applied numeric(18,2) not null check (amount_applied > 0),
  note           text,
  created_by     uuid default auth.uid() references public.profiles (id),
  created_at     timestamptz not null default now(),
  constraint payments_one_target check (
    (sale_id is not null)::int + (purchase_id is not null)::int = 1
  ),
  constraint payments_khr_whole check (currency = 'USD' or amount = round(amount))
);
create index payments_sale_idx on public.payments (sale_id);
create index payments_purchase_idx on public.payments (purchase_id);

create view public.v_inventory with (security_invoker = true) as
select
  p.id                              as product_id,
  p.sku,
  p.name,
  p.name_km,
  p.category_id,
  p.brand_id,
  p.unit,
  p.track_serial,
  p.low_stock_threshold,
  p.sale_price_usd,
  p.is_active,
  coalesce(sl.quantity_on_hand, 0)  as quantity_on_hand,
  coalesce(sl.quantity_on_hand, 0) <= p.low_stock_threshold as is_low_stock
from public.products p
left join public.stock_levels sl on sl.product_id = p.id;
