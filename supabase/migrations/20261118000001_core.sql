-- =====================================================================
-- CORE: enums, profiles/roles, settings, exchange rates, master data
-- =====================================================================

create type public.app_role       as enum ('admin', 'manager', 'staff', 'viewer');
create type public.currency_code  as enum ('USD', 'KHR');
create type public.movement_type  as enum (
  'opening', 'purchase_in', 'adjustment_in', 'sale_return_in',
  'sale_out', 'adjustment_out', 'purchase_return_out'
);
create type public.payment_status as enum ('unpaid', 'partial', 'paid');
create type public.doc_status     as enum ('completed', 'void');
create type public.serial_status  as enum ('in_stock', 'sold', 'damaged', 'returned_to_supplier');

create function public.set_updated_at()
returns trigger language plpgsql set search_path = '' as $$
begin
  new.updated_at := now();
  return new;
end $$;

-- ---------------------------------------------------------------------
-- Profiles (one per auth user) + role helpers
-- ---------------------------------------------------------------------
create table public.profiles (
  id         uuid primary key references auth.users (id) on delete cascade,
  full_name  text not null default '',
  email      text,
  role       public.app_role not null default 'viewer',
  is_active  boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create function public.current_app_role()
returns public.app_role
language sql stable security definer set search_path = '' as $$
  select role from public.profiles
  where id = (select auth.uid()) and is_active
$$;

create function public.is_active_user() returns boolean
language sql stable security definer set search_path = '' as $$
  select public.current_app_role() is not null
$$;

create function public.is_admin() returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce(public.current_app_role() = 'admin', false)
$$;

create function public.is_manager_up() returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce(public.current_app_role() in ('admin', 'manager'), false)
$$;

create function public.is_staff_up() returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce(public.current_app_role() in ('admin', 'manager', 'staff'), false)
$$;

-- Never allow the last active admin to be demoted, deactivated or deleted.
create function public.guard_last_admin()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if old.role = 'admin' and old.is_active
     and (tg_op = 'DELETE' or new.role <> 'admin' or not new.is_active) then
    if not exists (
      select 1 from public.profiles
      where role = 'admin' and is_active and id <> old.id
    ) then
      raise exception 'LAST_ADMIN: at least one active admin is required';
    end if;
  end if;
  if tg_op = 'DELETE' then return old; end if;
  return new;
end $$;

create trigger profiles_guard_last_admin
  before update or delete on public.profiles
  for each row execute function public.guard_last_admin();

create trigger profiles_updated_at
  before update on public.profiles
  for each row execute function public.set_updated_at();

-- First user ever = active admin. Everyone else = inactive viewer until approved.
create function public.handle_new_user()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  v_is_first boolean;
begin
  select not exists (select 1 from public.profiles) into v_is_first;

  insert into public.profiles (id, email, full_name, role, is_active)
  values (
    new.id,
    new.email,
    coalesce(new.raw_user_meta_data ->> 'full_name', ''),
    case when v_is_first then 'admin'::public.app_role else 'viewer'::public.app_role end,
    v_is_first
  );
  return new;
end $$;

create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- ---------------------------------------------------------------------
-- Company settings (exactly one row)
-- ---------------------------------------------------------------------
create table public.company_settings (
  id               smallint primary key default 1 check (id = 1),
  company_name     text not null default 'My Company',
  company_name_km  text,
  address          text,
  phone            text,
  email            text,
  tax_id           text,
  invoice_footer   text,
  default_currency public.currency_code not null default 'USD',
  updated_at       timestamptz not null default now()
);
insert into public.company_settings default values;

create trigger company_settings_updated_at
  before update on public.company_settings
  for each row execute function public.set_updated_at();

-- ---------------------------------------------------------------------
-- Exchange rates (history is kept; latest row = current rate)
-- ---------------------------------------------------------------------
create table public.exchange_rates (
  id          uuid primary key default gen_random_uuid(),
  rate_date   date not null default current_date,
  khr_per_usd numeric(12,2) not null check (khr_per_usd > 0),
  created_by  uuid references public.profiles (id),
  created_at  timestamptz not null default now()
);
create index exchange_rates_latest_idx
  on public.exchange_rates (rate_date desc, created_at desc);

insert into public.exchange_rates (rate_date, khr_per_usd) values (current_date, 4100);

create function public.get_current_rate()
returns numeric language sql stable set search_path = '' as $$
  select khr_per_usd from public.exchange_rates
  order by rate_date desc, created_at desc limit 1
$$;

-- ---------------------------------------------------------------------
-- Categories, brands
-- ---------------------------------------------------------------------
create table public.categories (
  id         uuid primary key default gen_random_uuid(),
  name       text not null check (length(trim(name)) > 0),
  name_km    text,
  is_active  boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create unique index categories_name_unique on public.categories (lower(name));
create trigger categories_updated_at
  before update on public.categories
  for each row execute function public.set_updated_at();

create table public.brands (
  id         uuid primary key default gen_random_uuid(),
  name       text not null check (length(trim(name)) > 0),
  is_active  boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create unique index brands_name_unique on public.brands (lower(name));
create trigger brands_updated_at
  before update on public.brands
  for each row execute function public.set_updated_at();

-- ---------------------------------------------------------------------
-- Products (selling price in USD; costs live in product_costs)
-- ---------------------------------------------------------------------
create table public.products (
  id                  uuid primary key default gen_random_uuid(),
  sku                 text not null check (length(trim(sku)) > 0),
  name                text not null check (length(trim(name)) > 0),
  name_km             text,
  category_id         uuid references public.categories (id) on delete restrict,
  brand_id            uuid references public.brands (id) on delete restrict,
  unit                text not null default 'pcs',
  barcode             text,
  description         text,
  track_serial        boolean not null default false,
  low_stock_threshold integer not null default 5 check (low_stock_threshold >= 0),
  sale_price_usd      numeric(18,2) not null default 0 check (sale_price_usd >= 0),
  is_active           boolean not null default true,
  created_at          timestamptz not null default now(),
  updated_at          timestamptz not null default now()
);
create unique index products_sku_unique on public.products (lower(sku));
create unique index products_barcode_unique on public.products (barcode) where barcode is not null;
create index products_category_idx on public.products (category_id);
create index products_brand_idx on public.products (brand_id);
create index products_name_idx on public.products (lower(name));
create trigger products_updated_at
  before update on public.products
  for each row execute function public.set_updated_at();

-- ---------------------------------------------------------------------
-- Customers, suppliers
-- ---------------------------------------------------------------------
create table public.customers (
  id         uuid primary key default gen_random_uuid(),
  name       text not null check (length(trim(name)) > 0),
  phone      text,
  email      text,
  address    text,
  note       text,
  is_active  boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index customers_name_idx on public.customers (lower(name));
create index customers_phone_idx on public.customers (phone);
create trigger customers_updated_at
  before update on public.customers
  for each row execute function public.set_updated_at();

create table public.suppliers (
  id             uuid primary key default gen_random_uuid(),
  name           text not null check (length(trim(name)) > 0),
  contact_person text,
  phone          text,
  email          text,
  address        text,
  note           text,
  is_active      boolean not null default true,
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now()
);
create index suppliers_name_idx on public.suppliers (lower(name));
create trigger suppliers_updated_at
  before update on public.suppliers
  for each row execute function public.set_updated_at();
