-- Migration 22: Admin-only safe delete for unused products and unused income codes.
-- Blocks deletion with clear error codes whenever any linked record exists.

create or replace function public.delete_unused_product(p_product_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not public.is_admin() then
    raise exception 'NO_PERMISSION: only administrators can delete products';
  end if;

  if not exists (select 1 from public.products where id = p_product_id) then
    raise exception 'NOT_FOUND: product not found';
  end if;

  if exists (select 1 from public.sale_items where product_id = p_product_id) then
    raise exception 'PRODUCT_IN_USE_SALES: cannot delete because this product has sales history';
  end if;
  if exists (select 1 from public.purchase_items where product_id = p_product_id) then
    raise exception 'PRODUCT_IN_USE_PURCHASES: cannot delete because this product has purchase history';
  end if;
  if exists (select 1 from public.stock_movements where product_id = p_product_id) then
    raise exception 'PRODUCT_IN_USE_MOVEMENTS: cannot delete because this product has stock movement history';
  end if;
  if exists (select 1 from public.serial_numbers where product_id = p_product_id) then
    raise exception 'PRODUCT_IN_USE_SERIALS: cannot delete because this product has serial numbers';
  end if;
  if exists (select 1 from public.stock_out_requests where product_id = p_product_id) then
    raise exception 'PRODUCT_IN_USE_STOCK_OUT: cannot delete because this product has stock-out requests';
  end if;

  delete from public.stock_levels where product_id = p_product_id;
  delete from public.product_costs where product_id = p_product_id;
  delete from public.products where id = p_product_id;
end $$;

create or replace function public.delete_unused_income_code(p_code text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not public.is_admin() then
    raise exception 'NO_PERMISSION: only administrators can delete income codes';
  end if;

  if p_code = '0008' then
    raise exception 'CORE_CODE_PROTECTED: wholesale code 0008 is required by POS';
  end if;

  if not exists (select 1 from public.income_codes where code = p_code) then
    raise exception 'NOT_FOUND: income code not found';
  end if;

  if exists (select 1 from public.sale_items where income_code = p_code) then
    raise exception 'CODE_IN_USE_SALES: cannot delete because this income code is used in sales';
  end if;
  if exists (select 1 from public.income_entries where income_code = p_code) then
    raise exception 'CODE_IN_USE_CASHBOOK: cannot delete because this income code has cashbook entries';
  end if;
  if exists (select 1 from public.categories where income_code = p_code) then
    raise exception 'CODE_IN_USE_CATEGORIES: cannot delete because categories are linked to this income code';
  end if;

  delete from public.income_codes where code = p_code;
end $$;

grant execute on function
  public.delete_unused_product(uuid),
  public.delete_unused_income_code(text)
to authenticated;

notify pgrst, 'reload schema';
