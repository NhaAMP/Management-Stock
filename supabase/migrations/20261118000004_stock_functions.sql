-- =====================================================================
-- STOCK FUNCTIONS: manual stock movements, serial handling, cost privacy
-- =====================================================================

alter table public.stock_movements
  add column reason text,
  add constraint stock_movements_reason_check check (
    reason is null or reason in
      ('opening', 'found', 'correction', 'damaged', 'lost', 'returned_to_supplier', 'other')
  );

-- Cost privacy: clients may read every column EXCEPT unit_cost_usd.
revoke select on public.stock_movements from authenticated;
grant select (
  id, product_id, movement_type, quantity_change, balance_after,
  reference_type, reference_id, reason, note, created_by, created_at
) on public.stock_movements to authenticated;

create function public.list_staff_names()
returns table (id uuid, display_name text)
language sql stable security definer set search_path = '' as $$
  select p.id, coalesce(nullif(p.full_name, ''), split_part(p.email, '@', 1))
  from public.profiles p
  where public.is_active_user()
$$;

create function public.record_stock_movement(
  p_product_id    uuid,
  p_movement_type public.movement_type,
  p_quantity      integer,
  p_reason        text,
  p_note          text default null,
  p_serials       text[] default null,
  p_unit_cost_usd numeric default null
) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_track      boolean;
  v_active     boolean;
  v_reason     text;
  v_note       text;
  v_serials    text[];
  v_count      integer;
  v_cost       numeric(18,4);
  v_signed     integer;
  v_move_id    uuid;
  v_balance    integer;
  v_updated    integer;
  v_new_status public.serial_status;
begin
  if not public.is_staff_up() then
    raise exception 'NO_PERMISSION: your role cannot record stock movements';
  end if;
  if p_movement_type not in ('opening', 'adjustment_in', 'adjustment_out') then
    raise exception 'INVALID_MOVEMENT_TYPE: only opening and adjustments are allowed here';
  end if;
  if p_movement_type = 'opening' and not public.is_manager_up() then
    raise exception 'NO_PERMISSION: only managers can record opening stock';
  end if;

  if p_quantity is null or p_quantity <= 0 or p_quantity > 100000 then
    raise exception 'INVALID_QUANTITY: quantity must be between 1 and 100000';
  end if;
  v_note := nullif(btrim(coalesce(p_note, '')), '');
  if v_note is not null and length(v_note) > 500 then
    raise exception 'NOTE_TOO_LONG: note is limited to 500 characters';
  end if;

  select track_serial, is_active into v_track, v_active
    from public.products where id = p_product_id;
  if not found then
    raise exception 'PRODUCT_NOT_FOUND: product does not exist';
  end if;
  if not v_active then
    raise exception 'PRODUCT_INACTIVE: product is inactive';
  end if;

  perform 1 from public.stock_levels where product_id = p_product_id for update;

  if p_movement_type = 'opening' then
    v_reason := 'opening';
    if exists (select 1 from public.stock_movements where product_id = p_product_id) then
      raise exception 'OPENING_NOT_ALLOWED: opening stock is only allowed before any other movement';
    end if;
    if p_unit_cost_usd is null or p_unit_cost_usd < 0 or p_unit_cost_usd > 1000000000 then
      raise exception 'INVALID_COST: opening stock needs a unit cost of 0 or more';
    end if;
    v_cost := round(p_unit_cost_usd, 4);
  else
    if p_unit_cost_usd is not null then
      raise exception 'INVALID_COST: cost is only accepted for opening stock';
    end if;
    v_reason := p_reason;
    if p_movement_type = 'adjustment_in' then
      if v_reason is null or v_reason not in ('found', 'correction', 'other') then
        raise exception 'INVALID_REASON: invalid reason for stock in';
      end if;
    else
      if v_reason is null or v_reason not in
         ('damaged', 'lost', 'returned_to_supplier', 'correction', 'other') then
        raise exception 'INVALID_REASON: invalid reason for stock out';
      end if;
      if v_track and v_reason not in ('damaged', 'returned_to_supplier') then
        raise exception 'INVALID_REASON: serial products can only be written off as damaged or returned';
      end if;
    end if;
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
  elsif p_serials is not null and cardinality(p_serials) > 0 then
    raise exception 'SERIAL_NOT_ALLOWED: this product does not track serial numbers';
  end if;

  if v_track and p_movement_type = 'adjustment_out' then
    v_new_status := case v_reason
      when 'damaged' then 'damaged'::public.serial_status
      else 'returned_to_supplier'::public.serial_status
    end;
    update public.serial_numbers
       set status = v_new_status
     where product_id = p_product_id
       and serial_number = any (v_serials)
       and status = 'in_stock';
    get diagnostics v_updated = row_count;
    if v_updated <> p_quantity then
      raise exception 'SERIAL_NOT_AVAILABLE: some serial numbers are not in stock';
    end if;
  end if;

  v_signed := case when p_movement_type = 'adjustment_out' then -p_quantity else p_quantity end;

  insert into public.stock_movements
    (product_id, movement_type, quantity_change, unit_cost_usd,
     reference_type, reason, note, created_by)
  values
    (p_product_id, p_movement_type, v_signed, v_cost,
     'adjustment', v_reason, v_note, auth.uid())
  returning id, balance_after into v_move_id, v_balance;

  if v_track and p_movement_type in ('opening', 'adjustment_in') then
    insert into public.serial_numbers (product_id, serial_number)
    select p_product_id, x from unnest(v_serials) as x;
  end if;

  if p_movement_type = 'opening' then
    update public.product_costs
       set avg_cost_usd = v_cost, last_cost_usd = v_cost, updated_at = now()
     where product_id = p_product_id;
  end if;

  return jsonb_build_object('movement_id', v_move_id, 'balance_after', v_balance);
end $$;

revoke all on function public.record_stock_movement(
  uuid, public.movement_type, integer, text, text, text[], numeric
) from public, anon;
grant execute on function public.record_stock_movement(
  uuid, public.movement_type, integer, text, text, text[], numeric
) to authenticated;

revoke all on function public.list_staff_names() from public, anon;
grant execute on function public.list_staff_names() to authenticated;
