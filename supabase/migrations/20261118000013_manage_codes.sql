-- Allow admins and managers to add and edit income & expense codes.
-- Deletion stays blocked so historical cashbook, sales, and category links remain intact;
-- codes can be deactivated via is_active = false instead.

grant insert, update on public.income_codes, public.expense_codes to authenticated;

drop policy if exists income_codes_insert on public.income_codes;
create policy income_codes_insert on public.income_codes
  for insert to authenticated
  with check ((select public.is_manager_up()));

drop policy if exists income_codes_update on public.income_codes;
create policy income_codes_update on public.income_codes
  for update to authenticated
  using ((select public.is_manager_up()))
  with check ((select public.is_manager_up()));

drop policy if exists expense_codes_insert on public.expense_codes;
create policy expense_codes_insert on public.expense_codes
  for insert to authenticated
  with check ((select public.is_manager_up()));

drop policy if exists expense_codes_update on public.expense_codes;
create policy expense_codes_update on public.expense_codes
  for update to authenticated
  using ((select public.is_manager_up()))
  with check ((select public.is_manager_up()));

notify pgrst, 'reload schema';
