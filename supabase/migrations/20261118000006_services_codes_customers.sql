-- =====================================================================
-- 6A-2: services, income/expense codes, customer phone key + v_customers
-- =====================================================================

create type public.item_type as enum ('product', 'service');

alter table public.products
  add column item_type public.item_type not null default 'product',
  add constraint products_service_rules
    check (item_type = 'product' or track_serial = false);

create function public.guard_product_item_type()
returns trigger language plpgsql set search_path = '' as $$
begin
  if new.item_type is distinct from old.item_type then
    raise exception 'ITEM_TYPE_LOCKED: product/service type cannot be changed; create a new item instead';
  end if;
  return new;
end $$;

create trigger products_guard_item_type
  before update on public.products
  for each row execute function public.guard_product_item_type();

create or replace function public.init_product_rows()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.item_type = 'product' then
    insert into public.stock_levels (product_id) values (new.id);
    insert into public.product_costs (product_id) values (new.id);
  end if;
  return new;
end $$;

create function public.guard_no_stock_for_service()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if exists (select 1 from public.products
              where id = new.product_id and item_type = 'service') then
    raise exception 'SERVICE_NO_STOCK: services do not have stock';
  end if;
  return new;
end $$;

create trigger stock_movements_a_service_guard
  before insert on public.stock_movements
  for each row execute function public.guard_no_stock_for_service();

create or replace view public.v_inventory with (security_invoker = true) as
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
left join public.stock_levels sl on sl.product_id = p.id
where p.item_type = 'product';

create table public.income_codes (
  code       text primary key check (code ~ '^\d{4}$'),
  name       text not null,
  name_km    text,
  note       text,
  posting    text not null default 'sales' check (posting in ('sales', 'manual')),
  is_active  boolean not null default true
);

insert into public.income_codes (code, name, posting) values
  ('0001', 'CCTV Package',                   'sales'),
  ('0002', 'Wireless Camera',                'sales'),
  ('0003', 'Check up service',               'sales'),
  ('0004', 'Installation & Repair Service',  'sales'),
  ('0005', 'Access control & Door Lock',     'sales'),
  ('0006', 'WiFi solution',                  'sales'),
  ('0007', 'Accessories',                    'sales'),
  ('0008', 'Wholesale',                      'sales'),
  ('0009', 'Cash back',                      'manual'),
  ('0010', 'EV',                             'manual'),
  ('0011', 'Other',                          'manual');

create table public.expense_groups (
  code    text primary key,
  name    text not null,
  name_km text
);

insert into public.expense_groups (code, name) values
  ('2.1', 'Office Expense'),
  ('2.2', 'Personnel Expense'),
  ('2.3', 'General Expense'),
  ('2.4', 'Administrative Expense'),
  ('2.5', 'Marketing Expense'),
  ('2.6', 'Tax Expense'),
  ('2.7', 'Depreciation and Amortization'),
  ('2.8', 'General Equipment Expense');

create table public.expense_codes (
  code        text primary key check (code ~ '^\d{3}$'),
  group_code  text not null references public.expense_groups (code),
  name        text not null,
  name_km     text,
  description text,
  kind        text not null default 'expense'
              check (kind in ('expense', 'receivable', 'non_cash', 'debt_payment')),
  admin_only  boolean not null default false,
  petty_cash  boolean not null default false,
  is_active   boolean not null default true,
  sort_order  integer generated always as identity
);

insert into public.expense_codes
  (code, group_code, name, description, kind, admin_only, petty_cash) values
  ('101', '2.1', 'Buy small items < $10',  'Small office supplies costing less than $10', 'expense', false, true),
  ('102', '2.1', 'Buy small items > $10',  'Larger office supplies costing more than $10', 'expense', false, true),
  ('103', '2.1', 'Supplies expenses',      'Supplies expenses', 'expense', false, false),
  ('104', '2.1', 'Building rental expense','Office rental expense', 'expense', false, false),
  ('105', '2.1', 'Utility expenses',       'Water bill for the company office', 'expense', false, false),
  ('106', '2.1', 'Fixed building',         'Contractor and repair costs for the office', 'expense', false, false),
  ('107', '2.1', 'EDC expense',            'Company electricity bill', 'expense', false, false),
  ('108', '2.1', 'Security expense',       'Security or company safety equipment expense', 'expense', false, false),
  ('136', '2.1', 'Fixed accessories',      'Repair of technician equipment', 'expense', false, false),
  ('137', '2.1', 'Other expense',          'Other expenses', 'expense', false, false),
  ('109', '2.2', 'Salaries expense',       'Salary expense', 'expense', false, false),
  ('110', '2.2', 'Director salary',        'Director''s salary', 'expense', true, false),
  ('111', '2.2', 'Wage expense',           'Wage expense', 'expense', false, false),
  ('112', '2.2', 'Bonuses expense',        'Bonus / additional pay expense', 'expense', false, false),
  ('113', '2.2', 'Employee training - work related', 'Staff training expense', 'expense', false, false),
  ('114', '2.2', 'Province / rental house for staff', 'Staff accommodation, staff meals and transport (provincial trips)', 'expense', false, false),
  ('115', '2.2', 'Per diem on holiday or added time', 'Allowance for overtime or days off', 'expense', false, false),
  ('116', '2.2', 'Other employee expense', 'Other staff expenses (making ID cards, etc.)', 'expense', false, false),
  ('117', '2.2', 'Health insurance',       'Staff health insurance', 'expense', false, false),
  ('118', '2.2', 'Phone card',             'Company phone card expense', 'expense', false, false),
  ('119', '2.2', 'Drinking water for staff', 'Buy drinking water for the office', 'expense', false, true),
  ('120', '2.2', 'Uniform / T-shirt',      'Uniform expense', 'expense', false, false),
  ('133', '2.2', 'Staff loan',             'Staff borrowing money (short term). Money to be repaid, not an expense.', 'receivable', true, false),
  ('134', '2.2', 'Cash advance',           'Regional manager or staff cash advance. Money to be repaid, not an expense.', 'receivable', true, false),
  ('135', '2.2', 'Staff/MD gasoline & car wash', 'Fuel / car wash expense for staff or MD', 'expense', false, true),
  ('121', '2.3', 'Fees and commission service', 'Fees and commissions to partners or customer referrers', 'expense', false, false),
  ('122', '2.3', 'Sale network expense',  'Coffee or meals with sales network', 'expense', false, false),
  ('123', '2.3', 'Shareholder coffee or food expense', 'Coffee or meals with shareholders', 'expense', false, false),
  ('124', '2.3', 'Staff party',            'Staff party', 'expense', false, false),
  ('138', '2.3', 'BNI membership',         'Membership joining fee and BNI service fee', 'expense', false, false),
  ('139', '2.3', 'ACAR',                   'ACAR tax audit fee', 'expense', false, false),
  ('140', '2.3', 'Office internet',        'Internet service fee', 'expense', false, false),
  ('125', '2.4', 'Pay penalty to customer','Compensation paid to customers for damages', 'expense', false, false),
  ('126', '2.4', 'Legal fees expense',     'Expenses for various legal processing', 'expense', false, false),
  ('127', '2.4', 'Buy office supplies or stationery', 'Purchase of office supplies', 'expense', false, false),
  ('128', '2.4', 'Charitable donation expense', 'Various charitable donations', 'expense', false, false),
  ('129', '2.5', 'Marketing expense',      'Marketing / advertising expense', 'expense', false, false),
  ('144', '2.6', 'Legal & ministry fees',  'Legal affairs expense and ministry registration fees', 'expense', false, false),
  ('130', '2.6', 'Tax expense',            'Tax payments + taxpayer service fees', 'expense', false, false),
  ('145', '2.7', 'Asset amortization',     'Asset depreciation / amortization. Non-cash: not paid from the drawer.', 'non_cash', true, false),
  ('146', '2.7', 'Bank installment',       'Bank loan installment payment. Only the interest part is an expense.', 'debt_payment', true, false),
  ('131', '2.8', 'Repairing & maintenance of company motorbikes/cars', 'Repair of company motorbikes / cars', 'expense', false, false),
  ('132', '2.8', 'Bidding documents',      'Bidding documents', 'expense', false, false);

alter table public.categories
  add column income_code text references public.income_codes (code) on delete restrict;

alter table public.customers add column phone_key text;

create function public.normalize_phone(p text)
returns text language plpgsql immutable set search_path = '' as $$
declare
  d text := regexp_replace(coalesce(p, ''), '\D', '', 'g');
begin
  if d = '' then return null; end if;
  d := regexp_replace(d, '^00', '');
  if d like '855%' and length(d) >= 11 then
    d := '0' || substr(d, 4);
  end if;
  return d;
end $$;

create function public.set_customer_phone_key()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  new.phone_key := public.normalize_phone(new.phone);
  return new;
end $$;

create trigger customers_phone_key
  before insert or update on public.customers
  for each row execute function public.set_customer_phone_key();

update public.customers set phone = phone;

create unique index customers_phone_key_unique
  on public.customers (phone_key) where phone_key is not null;

create view public.v_customers with (security_invoker = true) as
select
  c.id, c.name, c.phone, c.phone_key, c.email, c.address, c.note,
  c.is_active, c.created_at,
  count(s.id)        filter (where s.status = 'completed') as sales_count,
  min(s.sale_date)   filter (where s.status = 'completed') as first_sale_date,
  max(s.sale_date)   filter (where s.status = 'completed') as last_sale_date,
  coalesce(sum(s.total_usd) filter (where s.status = 'completed'), 0) as total_spent_usd
from public.customers c
left join public.sales s on s.customer_id = c.id
group by c.id;

revoke all on public.income_codes, public.expense_groups, public.expense_codes
  from anon, authenticated;
grant select on public.income_codes, public.expense_groups, public.expense_codes
  to authenticated;

revoke all on public.v_customers from anon;
grant select on public.v_customers to authenticated;

alter table public.income_codes   enable row level security;
alter table public.expense_groups enable row level security;
alter table public.expense_codes  enable row level security;

create policy income_codes_select on public.income_codes for select to authenticated
  using ((select public.is_active_user()));

create policy expense_groups_select on public.expense_groups for select to authenticated
  using ((select public.is_active_user()));

create policy expense_codes_select on public.expense_codes for select to authenticated
  using (
    (select public.is_manager_up())
    or (petty_cash and (select public.is_staff_up()))
  );
