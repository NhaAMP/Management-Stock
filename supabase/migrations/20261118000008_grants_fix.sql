-- Newer Supabase projects do not grant table access to "authenticated" automatically.
-- This grants the basics (RLS still decides rows) and re-applies every restriction.
-- Safe to run once on the database you already fixed by hand.
grant usage on schema public to authenticated;
grant select, insert, update, delete on all tables in schema public to authenticated;
grant usage, select on all sequences in schema public to authenticated;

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

revoke select on public.stock_movements from authenticated;
grant select (
  id, product_id, movement_type, quantity_change, balance_after,
  reference_type, reference_id, reason, note, created_by, created_at
) on public.stock_movements to authenticated;

revoke all on public.income_codes, public.expense_groups, public.expense_codes from authenticated;
grant select on public.income_codes, public.expense_groups, public.expense_codes to authenticated;
revoke insert, update, delete on public.v_inventory, public.v_customers from authenticated;

revoke all on all tables in schema public from anon;
notify pgrst, 'reload schema';
