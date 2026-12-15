-- =====================================================================
-- CASHBOOK TESTS: income_entries & expense_entries rules, RLS, approval
-- Run in Supabase SQL Editor (rolls back at the end).
-- Requires at least 1 active admin, 1 active manager, 1 active staff.
-- =====================================================================
do $$
declare
  v_admin   uuid;
  v_manager uuid;
  v_staff   uuid;
  v_inc_id  uuid;
  v_exp_id  uuid;
  v_adm_exp uuid;
  v_key     uuid;
  v_res     jsonb;
  n         integer;
begin
  select id into v_admin   from public.profiles where role = 'admin'   and is_active limit 1;
  select id into v_manager from public.profiles where role = 'manager' and is_active limit 1;
  select id into v_staff   from public.profiles where role = 'staff'   and is_active limit 1;
  if v_admin is null then raise exception 'No active admin found'; end if;

  -- Create temporary manager/staff users inside this rolled-back transaction if missing
  if v_manager is null then
    v_manager := gen_random_uuid();
    insert into auth.users (id, email, raw_user_meta_data)
    values (v_manager, 'test-manager-' || v_manager || '@example.com', '{"full_name":"Test Manager"}'::jsonb);
    update public.profiles set role = 'manager', is_active = true where id = v_manager;
  end if;

  if v_staff is null then
    v_staff := gen_random_uuid();
    insert into auth.users (id, email, raw_user_meta_data)
    values (v_staff, 'test-staff-' || v_staff || '@example.com', '{"full_name":"Test Staff"}'::jsonb);
    update public.profiles set role = 'staff', is_active = true where id = v_staff;
  end if;

  -- 1. Staff records manual income (0009 Cash back) in KHR (whole riel)
  perform set_config('request.jwt.claims',
    json_build_object('sub', v_staff, 'role', 'authenticated')::text, true);
  set local role authenticated;

  v_key := gen_random_uuid();
  v_res := public.record_income_entry(
    current_date, 'cash_khr', 'INV-001', '0009', 'Supplier rebate',
    41000, 'KHR', 'cash', v_key
  );
  v_inc_id := (v_res ->> 'id')::uuid;
  if (v_res ->> 'duplicate')::boolean then raise exception 'FAIL 1a: unexpected duplicate'; end if;

  -- Idempotency check
  v_res := public.record_income_entry(
    current_date, 'cash_khr', 'INV-001', '0009', 'Supplier rebate',
    41000, 'KHR', 'cash', v_key
  );
  if not (v_res ->> 'duplicate')::boolean then raise exception 'FAIL 1b: expected duplicate=true'; end if;

  -- Reject fractional KHR
  begin
    perform public.record_income_entry(
      current_date, 'cash_khr', null, '0010', null,
      100.5, 'KHR', 'cash', gen_random_uuid()
    );
    raise exception 'FAIL 2: fractional KHR allowed';
  exception when others then
    if sqlerrm not like 'INVALID_AMOUNT%' then raise; end if;
  end;

  -- Reject sales-only income code (0001) for manual entry
  begin
    perform public.record_income_entry(
      current_date, 'cash_usd', null, '0001', null,
      50, 'USD', 'cash', gen_random_uuid()
    );
    raise exception 'FAIL 3: manual entry allowed for sales code 0001';
  exception when others then
    if sqlerrm not like 'CODE_NOT_MANUAL%' then raise; end if;
  end;

  -- 2. Staff records petty-cash expense (101)
  v_res := public.record_expense_entry(
    current_date, 'cash_usd', 'RCP-10', '101', 'Pens and paper',
    0, 5.50, 'USD', 'cash', 'Stationery Shop', gen_random_uuid()
  );
  v_exp_id := (v_res ->> 'id')::uuid;

  -- Staff CANNOT record non-petty-cash expense (104 Building rental)
  begin
    perform public.record_expense_entry(
      current_date, 'aba_bank', null, '104', 'Rent',
      0, 500, 'USD', 'transfer', 'Landlord', gen_random_uuid()
    );
    raise exception 'FAIL 4: staff recorded non-petty-cash expense';
  exception when others then
    if sqlerrm not like 'NO_PERMISSION%' then raise; end if;
  end;

  -- Staff CANNOT approve expense
  begin
    perform public.approve_expense_entry(v_exp_id);
    raise exception 'FAIL 5: staff approved expense';
  exception when others then
    if sqlerrm not like 'NO_PERMISSION%' then raise; end if;
  end;

  -- 3. Manager records admin-only expense (110 Director salary) and tries to self-approve
  perform set_config('request.jwt.claims',
    json_build_object('sub', v_manager, 'role', 'authenticated')::text, true);

  v_res := public.record_expense_entry(
    current_date, 'aba_bank', null, '110', 'Monthly director salary',
    0, 1000, 'USD', 'transfer', 'Director', gen_random_uuid()
  );
  v_adm_exp := (v_res ->> 'id')::uuid;

  -- Manager CANNOT self-approve
  begin
    perform public.approve_expense_entry(v_adm_exp);
    raise exception 'FAIL 6: manager self-approved';
  exception when others then
    if sqlerrm not like 'SELF_APPROVAL_NOT_ALLOWED%' then raise; end if;
  end;

  -- Manager CAN approve staff petty-cash entry
  perform public.approve_expense_entry(v_exp_id);

  -- 4. Staff RLS: staff sees petty-cash (v_exp_id) but NOT admin-only (v_adm_exp)
  perform set_config('request.jwt.claims',
    json_build_object('sub', v_staff, 'role', 'authenticated')::text, true);
  select count(*) into n from public.v_expense_entries where id = v_adm_exp;
  if n <> 0 then raise exception 'FAIL 7: staff saw non-petty-cash expense'; end if;

  select count(*) into n from public.v_expense_entries where id = v_exp_id and approval_status = 'approved';
  if n <> 1 then raise exception 'FAIL 8: staff did not see approved petty-cash expense'; end if;

  -- Staff CANNOT void an already-approved expense
  begin
    perform public.void_expense_entry(v_exp_id, 'Oops');
    raise exception 'FAIL 9: staff voided approved expense';
  exception when others then
    if sqlerrm not like 'NO_PERMISSION%' then raise; end if;
  end;

  -- 5. Admin approves admin-only expense (110), then manager voids with reason
  perform set_config('request.jwt.claims',
    json_build_object('sub', v_admin, 'role', 'authenticated')::text, true);
  perform public.approve_expense_entry(v_adm_exp);

  -- Void requires reason
  begin
    perform public.void_income_entry(v_inc_id, '   ');
    raise exception 'FAIL 10: voided without reason';
  exception when others then
    if sqlerrm not like 'VOID_REASON_REQUIRED%' then raise; end if;
  end;

  perform public.void_income_entry(v_inc_id, 'Entered wrong currency');
  select count(*) into n from public.v_income_entries where id = v_inc_id and status = 'void';
  if n <> 1 then raise exception 'FAIL 11: income entry not voided'; end if;

  -- Direct table write must fail
  begin
    delete from public.expense_entries where id = v_exp_id;
    raise exception 'FAIL 12: direct delete succeeded';
  exception when insufficient_privilege then null;
  end;

  raise exception 'ALL CASHBOOK TESTS PASSED (transaction rolled back on purpose)';
end $$;
