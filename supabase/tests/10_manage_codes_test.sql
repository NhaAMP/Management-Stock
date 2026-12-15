-- Test 10: Admin/manager can insert and update income_codes & expense_codes; staff cannot.
-- Rolled back cleanly at the end.

do $$
declare
  v_mgr   uuid := gen_random_uuid();
  v_staff uuid := gen_random_uuid();
  v_name  text;
begin
  -- Create temporary manager & staff profiles for this rolled-back transaction
  insert into auth.users (id, email) values
    (v_mgr,   'test-codes-mgr@example.com'),
    (v_staff, 'test-codes-staff@example.com');

  insert into public.profiles (id, full_name, role, is_active) values
    (v_mgr,   'Test Manager', 'manager', true),
    (v_staff, 'Test Staff',   'staff',   true)
  on conflict (id) do update set
    full_name = excluded.full_name,
    role      = excluded.role,
    is_active = excluded.is_active;

  -- 1. Manager can add & update an income code
  perform set_config('request.jwt.claim.sub', v_mgr::text, true);
  perform set_config('request.jwt.claim.role', 'authenticated', true);
  set local role authenticated;

  insert into public.income_codes (code, name, name_km, posting, is_active)
  values ('0099', 'Test Income', 'ចំណូលសាកល្បង', 'manual', true);

  update public.income_codes
  set name = 'Test Income Updated', is_active = false
  where code = '0099';

  select name into v_name from public.income_codes where code = '0099';
  if v_name <> 'Test Income Updated' then
    raise exception 'FAIL 1: income code update failed';
  end if;

  -- 2. Manager can add & update an expense code
  insert into public.expense_codes (
    code, group_code, name, name_km, description, kind, admin_only, petty_cash, is_active
  ) values (
    '999', '2.1', 'Test Expense', 'ចំណាយសាកល្បង', 'Test desc', 'expense', false, true, true
  );

  update public.expense_codes
  set name = 'Test Expense Updated', petty_cash = false, is_active = false
  where code = '999';

  select name into v_name from public.expense_codes where code = '999';
  if v_name <> 'Test Expense Updated' then
    raise exception 'FAIL 2: expense code update failed';
  end if;

  -- 3. Staff cannot insert or update codes
  reset role;
  perform set_config('request.jwt.claim.sub', v_staff::text, true);
  set local role authenticated;

  begin
    insert into public.income_codes (code, name) values ('0098', 'Blocked');
    raise exception 'FAIL 3a: staff inserted income_code';
  exception when insufficient_privilege then null;
  end;

  begin
    update public.income_codes set name = 'Hacked' where code = '0001';
    if found then
      raise exception 'FAIL 3b: staff updated income_code';
    end if;
  exception when insufficient_privilege then null;
  end;

  begin
    insert into public.expense_codes (code, group_code, name) values ('998', '2.1', 'Blocked');
    raise exception 'FAIL 3c: staff inserted expense_code';
  exception when insufficient_privilege then null;
  end;

  reset role;
  raise exception 'ALL TESTS PASSED (transaction rolled back on purpose)';
exception
  when others then
    reset role;
    if sqlerrm like 'ALL TESTS PASSED%' then
      raise notice '%', sqlerrm;
    else
      raise;
    end if;
end $$;
