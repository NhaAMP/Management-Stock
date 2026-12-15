-- =====================================================================
-- SECURITY: privileges + Row Level Security
-- =====================================================================

revoke all on all tables    in schema public from anon;
revoke all on all functions in schema public from public, anon;
revoke all on all sequences in schema public from anon;

alter default privileges in schema public revoke all on tables    from anon;
alter default privileges in schema public revoke execute on functions from public, anon;

revoke truncate on all tables in schema public from authenticated;

revoke insert, update, delete on
  public.stock_levels, public.stock_movements, public.serial_numbers,
  public.purchases, public.purchase_items,
  public.sales, public.sale_items, public.sale_item_costs,
  public.payments, public.product_costs
from authenticated;

revoke all on public.document_counters from authenticated;

revoke update, delete on public.exchange_rates from authenticated;
revoke insert, delete on public.company_settings from authenticated;

revoke insert, update, delete on public.profiles from authenticated;
grant update (full_name, role, is_active) on public.profiles to authenticated;

grant execute on function
  public.current_app_role(), public.is_active_user(), public.is_admin(),
  public.is_manager_up(), public.is_staff_up(), public.get_current_rate()
to authenticated;

grant select on public.v_inventory to authenticated;

alter table public.profiles          enable row level security;
alter table public.company_settings  enable row level security;
alter table public.exchange_rates    enable row level security;
alter table public.categories        enable row level security;
alter table public.brands            enable row level security;
alter table public.products          enable row level security;
alter table public.product_costs     enable row level security;
alter table public.customers         enable row level security;
alter table public.suppliers         enable row level security;
alter table public.stock_levels      enable row level security;
alter table public.stock_movements   enable row level security;
alter table public.serial_numbers    enable row level security;
alter table public.purchases         enable row level security;
alter table public.purchase_items    enable row level security;
alter table public.sales             enable row level security;
alter table public.sale_items        enable row level security;
alter table public.sale_item_costs   enable row level security;
alter table public.payments          enable row level security;
alter table public.document_counters enable row level security;

create policy profiles_select on public.profiles for select to authenticated
  using (id = (select auth.uid()) or (select public.is_admin()));
create policy profiles_update on public.profiles for update to authenticated
  using ((select public.is_admin())) with check ((select public.is_admin()));

create policy settings_select on public.company_settings for select to authenticated
  using ((select public.is_active_user()));
create policy settings_update on public.company_settings for update to authenticated
  using ((select public.is_admin())) with check ((select public.is_admin()));

create policy rates_select on public.exchange_rates for select to authenticated
  using ((select public.is_active_user()));
create policy rates_insert on public.exchange_rates for insert to authenticated
  with check ((select public.is_manager_up()));

create policy categories_select on public.categories for select to authenticated
  using ((select public.is_active_user()));
create policy categories_insert on public.categories for insert to authenticated
  with check ((select public.is_manager_up()));
create policy categories_update on public.categories for update to authenticated
  using ((select public.is_manager_up())) with check ((select public.is_manager_up()));
create policy categories_delete on public.categories for delete to authenticated
  using ((select public.is_admin()));

create policy brands_select on public.brands for select to authenticated
  using ((select public.is_active_user()));
create policy brands_insert on public.brands for insert to authenticated
  with check ((select public.is_manager_up()));
create policy brands_update on public.brands for update to authenticated
  using ((select public.is_manager_up())) with check ((select public.is_manager_up()));
create policy brands_delete on public.brands for delete to authenticated
  using ((select public.is_admin()));

create policy products_select on public.products for select to authenticated
  using ((select public.is_active_user()));
create policy products_insert on public.products for insert to authenticated
  with check ((select public.is_manager_up()));
create policy products_update on public.products for update to authenticated
  using ((select public.is_manager_up())) with check ((select public.is_manager_up()));
create policy products_delete on public.products for delete to authenticated
  using ((select public.is_admin()));

create policy product_costs_select on public.product_costs for select to authenticated
  using ((select public.is_manager_up()));

create policy customers_select on public.customers for select to authenticated
  using ((select public.is_active_user()));
create policy customers_insert on public.customers for insert to authenticated
  with check ((select public.is_staff_up()));
create policy customers_update on public.customers for update to authenticated
  using ((select public.is_staff_up())) with check ((select public.is_staff_up()));
create policy customers_delete on public.customers for delete to authenticated
  using ((select public.is_admin()));

create policy suppliers_select on public.suppliers for select to authenticated
  using ((select public.is_active_user()));
create policy suppliers_insert on public.suppliers for insert to authenticated
  with check ((select public.is_manager_up()));
create policy suppliers_update on public.suppliers for update to authenticated
  using ((select public.is_manager_up())) with check ((select public.is_manager_up()));
create policy suppliers_delete on public.suppliers for delete to authenticated
  using ((select public.is_admin()));

create policy stock_levels_select on public.stock_levels for select to authenticated
  using ((select public.is_active_user()));
create policy stock_movements_select on public.stock_movements for select to authenticated
  using ((select public.is_active_user()));
create policy serial_numbers_select on public.serial_numbers for select to authenticated
  using ((select public.is_active_user()));
create policy sales_select on public.sales for select to authenticated
  using ((select public.is_active_user()));
create policy sale_items_select on public.sale_items for select to authenticated
  using ((select public.is_active_user()));

create policy sale_item_costs_select on public.sale_item_costs for select to authenticated
  using ((select public.is_manager_up()));
create policy purchases_select on public.purchases for select to authenticated
  using ((select public.is_manager_up()));
create policy purchase_items_select on public.purchase_items for select to authenticated
  using ((select public.is_manager_up()));

create policy payments_select on public.payments for select to authenticated
  using (
    (select public.is_active_user())
    and (sale_id is not null or (select public.is_manager_up()))
  );
