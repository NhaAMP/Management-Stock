-- Migration 16:
-- Support 3 modes in import_products:
--   'create'    (default): add new products only (skips existing SKUs)
--   'set_stock': update stock to exact CSV quantity (adjustment_in/out) + update prices if provided
--   'add_stock': add CSV quantity to current stock (adjustment_in) + update prices if provided

drop function if exists public.import_products(jsonb, boolean);

create or replace function public.import_products(
  p_rows    jsonb,
  p_dry_run boolean default true,
  p_mode    text    default 'create'
) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_mode       text := coalesce(nullif(btrim(p_mode), ''), 'create');
  v_results    jsonb := '[]'::jsonb;
  v_total      integer := 0;
  v_imported   integer := 0;
  v_skipped    integer := 0;
  v_seen_skus  text[] := '{}';
  v_seen_bars  text[] := '{}';
  v_sku        text;
  v_name       text;
  v_name_km    text;
  v_type_txt   text;
  v_type       public.item_type;
  v_cat_name   text;
  v_brand_name text;
  v_cat_id     uuid;
  v_brand_id   uuid;
  v_unit       text;
  v_barcode    text;
  v_sale_price numeric;
  v_ws_price   numeric;
  v_threshold  integer;
  v_track      boolean;
  v_open_qty   integer;
  v_open_cost  numeric;
  v_reason     text;
  v_prod_id    uuid;
  v_existing   record;
  v_cur_qty    integer;
  v_delta      integer;
  v_price_chg  boolean;
  v_detail     text;
  r            record;
begin
  if not public.is_manager_up() then
    raise exception 'NO_PERMISSION: only managers or admins can import products';
  end if;

  if v_mode not in ('create', 'set_stock', 'add_stock') then
    raise exception 'INVALID_REQUEST: invalid import mode';
  end if;

  if p_rows is null or jsonb_typeof(p_rows) <> 'array' then
    raise exception 'INVALID_REQUEST: rows must be a JSON array';
  end if;
  if jsonb_array_length(p_rows) > 1000 then
    raise exception 'INVALID_REQUEST: maximum 1000 rows per import';
  end if;

  for r in
    select
      row_number() over () as row_num,
      x.*
    from jsonb_to_recordset(p_rows) as x(
      sku text,
      name text,
      name_km text,
      item_type text,
      category text,
      brand text,
      unit text,
      barcode text,
      sale_price_usd numeric,
      wholesale_price_usd numeric,
      low_stock_threshold integer,
      track_serial boolean,
      opening_qty integer,
      opening_unit_cost numeric
    )
  loop
    v_total := v_total + 1;
    v_reason := null;
    v_cat_id := null;
    v_brand_id := null;
    v_delta := null;
    v_detail := null;

    v_sku := nullif(btrim(coalesce(r.sku, '')), '');

    -- =================================================================
    -- MODE: CREATE NEW PRODUCTS ONLY
    -- =================================================================
    if v_mode = 'create' then
      v_name       := nullif(btrim(coalesce(r.name, '')), '');
      v_name_km    := nullif(btrim(coalesce(r.name_km, '')), '');
      v_type_txt   := lower(coalesce(nullif(btrim(r.item_type), ''), 'product'));
      v_cat_name   := nullif(btrim(coalesce(r.category, '')), '');
      v_brand_name := nullif(btrim(coalesce(r.brand, '')), '');
      v_unit       := coalesce(nullif(btrim(r.unit), ''), 'pcs');
      v_barcode    := nullif(btrim(coalesce(r.barcode, '')), '');
      v_sale_price := coalesce(r.sale_price_usd, 0);
      v_ws_price   := r.wholesale_price_usd;
      v_threshold  := coalesce(r.low_stock_threshold, 5);
      v_track      := coalesce(r.track_serial, false);
      v_open_qty   := coalesce(r.opening_qty, 0);
      v_open_cost  := coalesce(r.opening_unit_cost, 0);

      if v_sku is null then
        v_reason := 'SKU_REQUIRED';
      elsif v_name is null then
        v_reason := 'NAME_REQUIRED';
      elsif v_type_txt not in ('product', 'service') then
        v_reason := 'INVALID_TYPE';
      elsif lower(v_sku) = any (v_seen_skus) then
        v_reason := 'DUPLICATE_SKU_IN_FILE';
      elsif exists (select 1 from public.products p where lower(p.sku) = lower(v_sku)) then
        v_reason := 'SKU_EXISTS';
      elsif v_barcode is not null and lower(v_barcode) = any (v_seen_bars) then
        v_reason := 'DUPLICATE_BARCODE_IN_FILE';
      elsif v_barcode is not null and exists (select 1 from public.products p where lower(p.barcode) = lower(v_barcode)) then
        v_reason := 'BARCODE_EXISTS';
      elsif v_sale_price < 0 or (v_ws_price is not null and v_ws_price < 0) then
        v_reason := 'INVALID_PRICE';
      elsif v_threshold < 0 then
        v_reason := 'INVALID_THRESHOLD';
      elsif v_open_qty < 0 or v_open_cost < 0 then
        v_reason := 'INVALID_OPENING_STOCK';
      end if;

      if v_reason is null then
        v_type := v_type_txt::public.item_type;
        if v_type = 'service' and (v_track or v_open_qty > 0) then
          v_reason := 'SERVICE_NO_STOCK';
        elsif v_track and v_open_qty > 0 then
          v_reason := 'SERIAL_OPENING_NOT_ALLOWED';
        end if;
      end if;

      if v_reason is null and v_cat_name is not null then
        select id into v_cat_id
          from public.categories
         where lower(name) = lower(v_cat_name)
            or lower(coalesce(name_km, '')) = lower(v_cat_name)
         limit 1;
        if not found then
          v_reason := 'CATEGORY_NOT_FOUND';
        end if;
      end if;

      if v_reason is null and v_brand_name is not null then
        select id into v_brand_id
          from public.brands
         where lower(name) = lower(v_brand_name)
         limit 1;
        if not found then
          v_reason := 'BRAND_NOT_FOUND';
        end if;
      end if;

      if v_reason is not null then
        v_skipped := v_skipped + 1;
        v_results := v_results || jsonb_build_object(
          'row', r.row_num,
          'sku', coalesce(v_sku, ''),
          'name', coalesce(v_name, ''),
          'status', 'skipped',
          'reason', v_reason
        );
      else
        v_seen_skus := array_append(v_seen_skus, lower(v_sku));
        if v_barcode is not null then
          v_seen_bars := array_append(v_seen_bars, lower(v_barcode));
        end if;

        if not p_dry_run then
          insert into public.products (
            item_type, sku, name, name_km, category_id, brand_id, unit,
            barcode, track_serial, low_stock_threshold, sale_price_usd, wholesale_price_usd
          ) values (
            v_type, v_sku, v_name, v_name_km, v_cat_id, v_brand_id, v_unit,
            v_barcode, v_track, case when v_type = 'service' then 0 else v_threshold end,
            round(v_sale_price, 2),
            case when v_ws_price is null then null else round(v_ws_price, 2) end
          ) returning id into v_prod_id;

          if v_type = 'product' and v_open_qty > 0 then
            perform public.record_stock_movement(
              v_prod_id,
              'opening'::public.movement_type,
              v_open_qty,
              'opening',
              'Bulk product import',
              null,
              round(v_open_cost, 4)
            );
          end if;
        end if;

        v_imported := v_imported + 1;
        v_results := v_results || jsonb_build_object(
          'row', r.row_num,
          'sku', v_sku,
          'name', v_name,
          'status', case when p_dry_run then 'will_import' else 'imported' end,
          'reason', null
        );
      end if;

    -- =================================================================
    -- MODE: UPDATE STOCK & PRICES FOR EXISTING SKUs ('set_stock' | 'add_stock')
    -- =================================================================
    else
      v_sale_price := r.sale_price_usd;
      v_ws_price   := r.wholesale_price_usd;
      v_open_qty   := r.opening_qty;

      if v_sku is null then
        v_reason := 'SKU_REQUIRED';
      elsif lower(v_sku) = any (v_seen_skus) then
        v_reason := 'DUPLICATE_SKU_IN_FILE';
      else
        select p.id, p.sku, p.name, p.item_type, p.track_serial,
               p.sale_price_usd, p.wholesale_price_usd,
               coalesce(sl.quantity_on_hand, 0) as qty_on_hand
          into v_existing
          from public.products p
          left join public.stock_levels sl on sl.product_id = p.id
         where lower(p.sku) = lower(v_sku)
         limit 1;

        if not found then
          v_reason := 'SKU_NOT_FOUND';
        elsif (v_sale_price is not null and v_sale_price < 0)
           or (v_ws_price is not null and v_ws_price < 0) then
          v_reason := 'INVALID_PRICE';
        elsif v_open_qty is not null and v_open_qty < 0 then
          v_reason := 'INVALID_OPENING_STOCK';
        elsif v_open_qty is not null and v_existing.item_type = 'service'
              and (v_mode = 'set_stock' or v_open_qty > 0) then
          v_reason := 'SERVICE_NO_STOCK';
        elsif v_open_qty is not null and v_existing.track_serial
              and (v_mode = 'set_stock' or v_open_qty > 0) then
          v_reason := 'SERIAL_USE_STOCK_IN_OUT';
        end if;
      end if;

      if v_reason is null then
        v_cur_qty := v_existing.qty_on_hand;
        if v_open_qty is not null and v_existing.item_type = 'product' and not v_existing.track_serial then
          if v_mode = 'set_stock' then
            v_delta := v_open_qty - v_cur_qty;
          else
            v_delta := v_open_qty;
          end if;
        else
          v_delta := 0;
        end if;

        v_price_chg :=
          (v_sale_price is not null and round(v_sale_price, 2) is distinct from v_existing.sale_price_usd)
          or (v_ws_price is not null and round(v_ws_price, 2) is distinct from v_existing.wholesale_price_usd);

        if coalesce(v_delta, 0) = 0 and not v_price_chg then
          v_reason := 'NO_CHANGE';
        end if;
      end if;

      if v_reason is not null then
        v_skipped := v_skipped + 1;
        v_results := v_results || jsonb_build_object(
          'row', r.row_num,
          'sku', coalesce(v_sku, ''),
          'name', coalesce(v_existing.name, nullif(btrim(coalesce(r.name, '')), ''), ''),
          'status', 'skipped',
          'reason', v_reason
        );
      else
        v_seen_skus := array_append(v_seen_skus, lower(v_sku));

        if not p_dry_run then
          if v_price_chg then
            update public.products
               set sale_price_usd = case
                     when v_sale_price is not null then round(v_sale_price, 2)
                     else sale_price_usd
                   end,
                   wholesale_price_usd = case
                     when v_ws_price is not null then round(v_ws_price, 2)
                     else wholesale_price_usd
                   end
             where id = v_existing.id;
          end if;

          if v_delta > 0 then
            perform public.record_stock_movement(
              v_existing.id,
              'adjustment_in'::public.movement_type,
              v_delta,
              'correction',
              'Bulk stock update',
              null,
              null
            );
          elsif v_delta < 0 then
            perform public.record_stock_movement(
              v_existing.id,
              'adjustment_out'::public.movement_type,
              abs(v_delta),
              'correction',
              'Bulk stock update',
              null,
              null
            );
          end if;
        end if;

        if v_delta > 0 and v_price_chg then
          v_detail := '+' || v_delta || ', price';
        elsif v_delta < 0 and v_price_chg then
          v_detail := v_delta || ', price';
        elsif v_delta > 0 then
          v_detail := '+' || v_delta;
        elsif v_delta < 0 then
          v_detail := v_delta::text;
        else
          v_detail := 'price';
        end if;

        v_imported := v_imported + 1;
        v_results := v_results || jsonb_build_object(
          'row', r.row_num,
          'sku', v_existing.sku,
          'name', v_existing.name,
          'status', case when p_dry_run then 'will_update' else 'updated' end,
          'reason', v_detail
        );
      end if;
    end if;
  end loop;

  if not p_dry_run and v_imported > 0 then
    insert into public.product_import_logs (imported_by, total_rows, imported_count, skipped_count)
    values (auth.uid(), v_total, v_imported, v_skipped);
  end if;

  return jsonb_build_object(
    'dry_run', p_dry_run,
    'mode', v_mode,
    'total', v_total,
    'imported', v_imported,
    'skipped', v_skipped,
    'rows', v_results
  );
end $$;

grant execute on function public.import_products(jsonb, boolean, text) to authenticated;

notify pgrst, 'reload schema';
