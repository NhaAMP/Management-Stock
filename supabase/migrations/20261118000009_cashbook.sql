-- =====================================================================
-- CASHBOOK: income_entries, expense_entries, views, RLS, and RPCs
-- =====================================================================

create type public.cashbook_account as enum ('cash_usd', 'cash_khr', 'aba_bank');
create type public.cashbook_mode    as enum ('cash', 'transfer', 'qr', 'cheque');
create type public.approval_status  as enum ('pending', 'approved');

-- Helper to resolve a user's display name for views without exposing profiles table
create function public.profile_display_name(p_id uuid)
returns text
language sql stable security definer set search_path = '' as $$
  select coalesce(nullif(btrim(full_name), ''), email)
  from public.profiles
  where id = p_id
$$;

-- ---------------------------------------------------------------------
-- Income sheet
-- ---------------------------------------------------------------------
create table public.income_entries (
  id              uuid primary key default gen_random_uuid(),
  entry_date      date not null default ((now() at time zone 'Asia/Phnom_Penh')::date),
  type_account    public.cashbook_account not null,
  code_invoice    text,
  income_code     text not null references public.income_codes (code) on delete restrict,
  noted           text,
  cash_in         numeric(18,2) not null check (cash_in > 0),
  currency        public.currency_code not null,
  exchange_rate   numeric(12,2) not null check (exchange_rate > 0),
  cash_in_usd     numeric(18,4) not null check (cash_in_usd > 0),
  mode            public.cashbook_mode not null,
  sale_id         uuid references public.sales (id) on delete restrict,
  status          public.doc_status not null default 'completed',
  created_by      uuid not null default auth.uid() references public.profiles (id),
  created_at      timestamptz not null default now(),
  voided_at       timestamptz,
  voided_by       uuid references public.profiles (id),
  void_reason     text,
  idempotency_key uuid,
  constraint income_entries_khr_whole check (
    currency = 'USD' or cash_in = round(cash_in)
  ),
  constraint income_entries_void_fields check (
    (status = 'completed' and voided_at is null and voided_by is null and void_reason is null)
    or (status = 'void' and voided_at is not null and voided_by is not null and length(btrim(coalesce(void_reason, ''))) > 0)
  )
);

create index income_entries_date_idx on public.income_entries (entry_date desc, created_at desc);
create index income_entries_code_idx on public.income_entries (income_code);
create index income_entries_sale_idx on public.income_entries (sale_id) where sale_id is not null;
create unique index income_entries_idempotency_unique
  on public.income_entries (idempotency_key) where idempotency_key is not null;

-- ---------------------------------------------------------------------
-- Expense sheet
-- ---------------------------------------------------------------------
create table public.expense_entries (
  id              uuid primary key default gen_random_uuid(),
  entry_date      date not null default ((now() at time zone 'Asia/Phnom_Penh')::date),
  type_account    public.cashbook_account not null,
  code_invoice    text,
  expense_code    text not null references public.expense_codes (code) on delete restrict,
  noted           text,
  cash_in         numeric(18,2) not null default 0 check (cash_in >= 0),
  cash_out        numeric(18,2) not null default 0 check (cash_out >= 0),
  currency        public.currency_code not null,
  exchange_rate   numeric(12,2) not null check (exchange_rate > 0),
  cash_in_usd     numeric(18,4) not null default 0 check (cash_in_usd >= 0),
  cash_out_usd    numeric(18,4) not null default 0 check (cash_out_usd >= 0),
  mode            public.cashbook_mode not null,
  payee_payer     text,
  approval_status public.approval_status not null default 'pending',
  approved_by     uuid references public.profiles (id),
  approved_at     timestamptz,
  status          public.doc_status not null default 'completed',
  created_by      uuid not null default auth.uid() references public.profiles (id),
  created_at      timestamptz not null default now(),
  voided_at       timestamptz,
  voided_by       uuid references public.profiles (id),
  void_reason     text,
  idempotency_key uuid,
  constraint expense_entries_nonzero check (cash_in > 0 or cash_out > 0),
  constraint expense_entries_khr_whole check (
    currency = 'USD' or (cash_in = round(cash_in) and cash_out = round(cash_out))
  ),
  constraint expense_entries_approval_fields check (
    (approval_status = 'pending' and approved_by is null and approved_at is null)
    or (approval_status = 'approved' and approved_by is not null and approved_at is not null and approved_by <> created_by)
  ),
  constraint expense_entries_void_fields check (
    (status = 'completed' and voided_at is null and voided_by is null and void_reason is null)
    or (status = 'void' and voided_at is not null and voided_by is not null and length(btrim(coalesce(void_reason, ''))) > 0)
  )
);

create index expense_entries_date_idx on public.expense_entries (entry_date desc, created_at desc);
create index expense_entries_code_idx on public.expense_entries (expense_code);
create index expense_entries_approval_idx on public.expense_entries (approval_status, status);
create unique index expense_entries_idempotency_unique
  on public.expense_entries (idempotency_key) where idempotency_key is not null;

-- ---------------------------------------------------------------------
-- Views with display names & code metadata
-- ---------------------------------------------------------------------
create view public.v_income_entries with (security_invoker = true) as
select
  ie.id,
  ie.entry_date,
  ie.type_account,
  ie.code_invoice,
  ie.income_code,
  ic.name       as code_name,
  ic.name_km    as code_name_km,
  ic.posting    as code_posting,
  ie.noted,
  ie.cash_in,
  ie.currency,
  ie.exchange_rate,
  ie.cash_in_usd,
  ie.mode,
  ie.sale_id,
  ie.status,
  ie.created_by,
  public.profile_display_name(ie.created_by) as created_by_name,
  ie.created_at,
  ie.voided_at,
  ie.voided_by,
  public.profile_display_name(ie.voided_by)  as voided_by_name,
  ie.void_reason
from public.income_entries ie
join public.income_codes ic on ic.code = ie.income_code;

create view public.v_expense_entries with (security_invoker = true) as
select
  ee.id,
  ee.entry_date,
  ee.type_account,
  ee.code_invoice,
  ee.expense_code,
  ec.name       as code_name,
  ec.name_km    as code_name_km,
  ec.group_code,
  ec.kind       as code_kind,
  ec.admin_only,
  ec.petty_cash,
  ee.noted,
  ee.cash_in,
  ee.cash_out,
  ee.currency,
  ee.exchange_rate,
  ee.cash_in_usd,
  ee.cash_out_usd,
  ee.mode,
  ee.payee_payer,
  ee.approval_status,
  ee.approved_by,
  public.profile_display_name(ee.approved_by) as approved_by_name,
  ee.approved_at,
  ee.status,
  ee.created_by,
  public.profile_display_name(ee.created_by)  as created_by_name,
  ee.created_at,
  ee.voided_at,
  ee.voided_by,
  public.profile_display_name(ee.voided_by)   as voided_by_name,
  ee.void_reason
from public.expense_entries ee
join public.expense_codes ec on ec.code = ee.expense_code;

-- ---------------------------------------------------------------------
-- Privileges & RLS
-- ---------------------------------------------------------------------
revoke all on public.income_entries, public.expense_entries from anon, authenticated;
grant select on public.income_entries, public.expense_entries to authenticated;

revoke all on public.v_income_entries, public.v_expense_entries from anon, authenticated;
grant select on public.v_income_entries, public.v_expense_entries to authenticated;

alter table public.income_entries  enable row level security;
alter table public.expense_entries enable row level security;

create policy income_entries_select on public.income_entries for select to authenticated
  using ((select public.is_active_user()));

create policy expense_entries_select on public.expense_entries for select to authenticated
  using (
    (select public.is_manager_up())
    or (
      (select public.is_staff_up())
      and exists (
        select 1 from public.expense_codes ec
        where ec.code = expense_code and ec.petty_cash
      )
    )
  );

-- ---------------------------------------------------------------------
-- RPC: record_income_entry
-- ---------------------------------------------------------------------
create function public.record_income_entry(
  p_entry_date      date,
  p_type_account    public.cashbook_account,
  p_code_invoice    text,
  p_income_code     text,
  p_noted           text,
  p_cash_in         numeric,
  p_currency        public.currency_code,
  p_mode            public.cashbook_mode,
  p_idempotency_key uuid
) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_today     date := (now() at time zone 'Asia/Phnom_Penh')::date;
  v_date      date := coalesce(p_entry_date, (now() at time zone 'Asia/Phnom_Penh')::date);
  v_invoice   text := nullif(btrim(coalesce(p_code_invoice, '')), '');
  v_noted     text := nullif(btrim(coalesce(p_noted, '')), '');
  v_scale     integer;
  v_rate      numeric(12,2);
  v_cash_usd  numeric(18,4);
  v_existing  record;
  v_code_rec  record;
  v_id        uuid;
begin
  if not public.is_staff_up() then
    raise exception 'NO_PERMISSION: your role cannot record income entries';
  end if;
  if p_idempotency_key is null then
    raise exception 'INVALID_REQUEST: missing request key';
  end if;

  select id, created_by into v_existing
    from public.income_entries where idempotency_key = p_idempotency_key;
  if found then
    if v_existing.created_by is distinct from auth.uid() then
      raise exception 'INVALID_REQUEST: request key already used';
    end if;
    return jsonb_build_object('id', v_existing.id, 'duplicate', true);
  end if;

  if p_type_account is null then raise exception 'INVALID_REQUEST: account type required'; end if;
  if p_currency is null then raise exception 'INVALID_REQUEST: currency required'; end if;
  if p_mode is null then raise exception 'INVALID_REQUEST: payment mode required'; end if;
  if v_date > v_today then raise exception 'INVALID_DATE: entry date cannot be in the future'; end if;
  if v_invoice is not null and length(v_invoice) > 100 then
    raise exception 'INVALID_REQUEST: invoice code is too long';
  end if;
  if v_noted is not null and length(v_noted) > 500 then
    raise exception 'NOTE_TOO_LONG: note is limited to 500 characters';
  end if;

  select code, posting, is_active into v_code_rec
    from public.income_codes where code = p_income_code;
  if not found or not v_code_rec.is_active then
    raise exception 'INVALID_CODE: income code not found or inactive';
  end if;
  if v_code_rec.posting <> 'manual' then
    raise exception 'CODE_NOT_MANUAL: sales income codes are posted automatically from sales';
  end if;

  v_scale := case when p_currency = 'KHR' then 0 else 2 end;
  if p_cash_in is null or p_cash_in <= 0 or p_cash_in > 1000000000
     or p_cash_in <> round(p_cash_in, v_scale) then
    raise exception 'INVALID_AMOUNT: invalid cash in amount';
  end if;

  v_rate := public.get_current_rate();
  if v_rate is null then
    raise exception 'EXCHANGE_RATE_MISSING: no exchange rate has been set';
  end if;

  v_cash_usd := case when p_currency = 'USD' then p_cash_in else round(p_cash_in / v_rate, 4) end;

  insert into public.income_entries (
    entry_date, type_account, code_invoice, income_code, noted,
    cash_in, currency, exchange_rate, cash_in_usd, mode,
    created_by, idempotency_key
  ) values (
    v_date, p_type_account, v_invoice, p_income_code, v_noted,
    p_cash_in, p_currency, v_rate, v_cash_usd, p_mode,
    auth.uid(), p_idempotency_key
  ) returning id into v_id;

  return jsonb_build_object('id', v_id, 'duplicate', false);
end $$;

-- ---------------------------------------------------------------------
-- RPC: void_income_entry
-- ---------------------------------------------------------------------
create function public.void_income_entry(
  p_id     uuid,
  p_reason text
) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_reason text := nullif(btrim(coalesce(p_reason, '')), '');
  v_row    record;
begin
  if not public.is_staff_up() then
    raise exception 'NO_PERMISSION: your role cannot void entries';
  end if;
  if v_reason is null or length(v_reason) > 500 then
    raise exception 'VOID_REASON_REQUIRED: a void reason is required (max 500 characters)';
  end if;

  select id, status, sale_id, created_by into v_row
    from public.income_entries where id = p_id for update;
  if not found then
    raise exception 'NOT_FOUND: income entry not found';
  end if;
  if v_row.sale_id is not null then
    raise exception 'SALE_LINKED: sale-generated income entries must be voided from the sale';
  end if;
  if not public.is_manager_up() and v_row.created_by is distinct from auth.uid() then
    raise exception 'NO_PERMISSION: staff can only void their own entries';
  end if;
  if v_row.status = 'void' then
    raise exception 'ALREADY_VOID: entry is already voided';
  end if;

  update public.income_entries
     set status = 'void',
         voided_at = now(),
         voided_by = auth.uid(),
         void_reason = v_reason
   where id = p_id;
end $$;

-- ---------------------------------------------------------------------
-- RPC: record_expense_entry
-- ---------------------------------------------------------------------
create function public.record_expense_entry(
  p_entry_date      date,
  p_type_account    public.cashbook_account,
  p_code_invoice    text,
  p_expense_code    text,
  p_noted           text,
  p_cash_in         numeric,
  p_cash_out        numeric,
  p_currency        public.currency_code,
  p_mode            public.cashbook_mode,
  p_payee_payer     text,
  p_idempotency_key uuid
) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_today      date := (now() at time zone 'Asia/Phnom_Penh')::date;
  v_date       date := coalesce(p_entry_date, (now() at time zone 'Asia/Phnom_Penh')::date);
  v_invoice    text := nullif(btrim(coalesce(p_code_invoice, '')), '');
  v_noted      text := nullif(btrim(coalesce(p_noted, '')), '');
  v_payee      text := nullif(btrim(coalesce(p_payee_payer, '')), '');
  v_in         numeric := coalesce(p_cash_in, 0);
  v_out        numeric := coalesce(p_cash_out, 0);
  v_scale      integer;
  v_rate       numeric(12,2);
  v_in_usd     numeric(18,4);
  v_out_usd    numeric(18,4);
  v_existing   record;
  v_code_rec   record;
  v_id         uuid;
begin
  if not public.is_staff_up() then
    raise exception 'NO_PERMISSION: your role cannot record expense entries';
  end if;
  if p_idempotency_key is null then
    raise exception 'INVALID_REQUEST: missing request key';
  end if;

  select id, created_by into v_existing
    from public.expense_entries where idempotency_key = p_idempotency_key;
  if found then
    if v_existing.created_by is distinct from auth.uid() then
      raise exception 'INVALID_REQUEST: request key already used';
    end if;
    return jsonb_build_object('id', v_existing.id, 'duplicate', true);
  end if;

  if p_type_account is null then raise exception 'INVALID_REQUEST: account type required'; end if;
  if p_currency is null then raise exception 'INVALID_REQUEST: currency required'; end if;
  if p_mode is null then raise exception 'INVALID_REQUEST: payment mode required'; end if;
  if v_date > v_today then raise exception 'INVALID_DATE: entry date cannot be in the future'; end if;
  if v_invoice is not null and length(v_invoice) > 100 then
    raise exception 'INVALID_REQUEST: invoice code is too long';
  end if;
  if v_noted is not null and length(v_noted) > 500 then
    raise exception 'NOTE_TOO_LONG: note is limited to 500 characters';
  end if;
  if v_payee is not null and length(v_payee) > 200 then
    raise exception 'INVALID_REQUEST: payee/payer is too long';
  end if;

  select code, admin_only, petty_cash, is_active into v_code_rec
    from public.expense_codes where code = p_expense_code;
  if not found or not v_code_rec.is_active then
    raise exception 'INVALID_CODE: expense code not found or inactive';
  end if;
  if not public.is_manager_up() and not v_code_rec.petty_cash then
    raise exception 'NO_PERMISSION: staff can only record petty-cash expense codes';
  end if;

  v_scale := case when p_currency = 'KHR' then 0 else 2 end;
  if v_in < 0 or v_out < 0 or (v_in = 0 and v_out = 0)
     or v_in > 1000000000 or v_out > 1000000000
     or v_in <> round(v_in, v_scale) or v_out <> round(v_out, v_scale) then
    raise exception 'INVALID_AMOUNT: invalid cash in/out amount';
  end if;

  v_rate := public.get_current_rate();
  if v_rate is null then
    raise exception 'EXCHANGE_RATE_MISSING: no exchange rate has been set';
  end if;

  v_in_usd  := case when p_currency = 'USD' then v_in  else round(v_in / v_rate, 4) end;
  v_out_usd := case when p_currency = 'USD' then v_out else round(v_out / v_rate, 4) end;

  insert into public.expense_entries (
    entry_date, type_account, code_invoice, expense_code, noted,
    cash_in, cash_out, currency, exchange_rate, cash_in_usd, cash_out_usd,
    mode, payee_payer, created_by, idempotency_key
  ) values (
    v_date, p_type_account, v_invoice, p_expense_code, v_noted,
    v_in, v_out, p_currency, v_rate, v_in_usd, v_out_usd,
    p_mode, v_payee, auth.uid(), p_idempotency_key
  ) returning id into v_id;

  return jsonb_build_object('id', v_id, 'duplicate', false);
end $$;

-- ---------------------------------------------------------------------
-- RPC: approve_expense_entry
-- ---------------------------------------------------------------------
create function public.approve_expense_entry(
  p_id uuid
) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_row record;
begin
  if not public.is_manager_up() then
    raise exception 'NO_PERMISSION: only managers or admins can approve expenses';
  end if;

  select ee.id, ee.status, ee.approval_status, ee.created_by, ec.admin_only
    into v_row
    from public.expense_entries ee
    join public.expense_codes ec on ec.code = ee.expense_code
   where ee.id = p_id
   for update of ee;

  if not found then
    raise exception 'NOT_FOUND: expense entry not found';
  end if;
  if v_row.status = 'void' then
    raise exception 'ALREADY_VOID: cannot approve a voided entry';
  end if;
  if v_row.approval_status = 'approved' then
    raise exception 'ALREADY_APPROVED: expense entry is already approved';
  end if;
  if v_row.created_by = auth.uid() then
    raise exception 'SELF_APPROVAL_NOT_ALLOWED: you cannot approve your own entry';
  end if;
  if v_row.admin_only and not public.is_admin() then
    raise exception 'ADMIN_APPROVAL_REQUIRED: this expense code requires admin approval';
  end if;

  update public.expense_entries
     set approval_status = 'approved',
         approved_by = auth.uid(),
         approved_at = now()
   where id = p_id;
end $$;

-- ---------------------------------------------------------------------
-- RPC: void_expense_entry
-- ---------------------------------------------------------------------
create function public.void_expense_entry(
  p_id     uuid,
  p_reason text
) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_reason text := nullif(btrim(coalesce(p_reason, '')), '');
  v_row    record;
begin
  if not public.is_staff_up() then
    raise exception 'NO_PERMISSION: your role cannot void entries';
  end if;
  if v_reason is null or length(v_reason) > 500 then
    raise exception 'VOID_REASON_REQUIRED: a void reason is required (max 500 characters)';
  end if;

  select id, status, approval_status, created_by into v_row
    from public.expense_entries where id = p_id for update;
  if not found then
    raise exception 'NOT_FOUND: expense entry not found';
  end if;
  if not public.is_manager_up() then
    if v_row.created_by is distinct from auth.uid() then
      raise exception 'NO_PERMISSION: staff can only void their own entries';
    end if;
    if v_row.approval_status = 'approved' then
      raise exception 'NO_PERMISSION: only managers can void an approved entry';
    end if;
  end if;
  if v_row.status = 'void' then
    raise exception 'ALREADY_VOID: entry is already voided';
  end if;

  update public.expense_entries
     set status = 'void',
         voided_at = now(),
         voided_by = auth.uid(),
         void_reason = v_reason
   where id = p_id;
end $$;

-- Grant RPC execution to authenticated
grant execute on function
  public.profile_display_name(uuid),
  public.record_income_entry(date, public.cashbook_account, text, text, text, numeric, public.currency_code, public.cashbook_mode, uuid),
  public.void_income_entry(uuid, text),
  public.record_expense_entry(date, public.cashbook_account, text, text, text, numeric, numeric, public.currency_code, public.cashbook_mode, text, uuid),
  public.approve_expense_entry(uuid),
  public.void_expense_entry(uuid, text)
to authenticated;

notify pgrst, 'reload schema';
