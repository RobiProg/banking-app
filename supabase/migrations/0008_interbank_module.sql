-- ============================================================
-- SmartBank — 0008_interbank_module.sql
-- Independent Interbank Transfer Module (Additive Only)
--
-- CRITICAL SAFETY GUARANTEE:
--   Does NOT modify any existing tables, columns, relationships,
--   RLS policies, triggers, or internal transfer RPCs.
--
-- Adds 10 additive tables:
--   1. interbank_banks
--   2. interbank_accounts
--   3. interbank_batches
--   4. interbank_transfers
--   5. interbank_transfer_events
--   6. interbank_ledger_accounts
--   7. interbank_ledger_entries
--   8. interbank_provider_logs
--   9. interbank_reconciliation
--  10. interbank_security_pins (additive PIN hash store for Screen #7)
--
-- Currency: BDT (NUMERIC(18,2))
-- Rails: RTGS, NPSB, BEFTN (Simulated)
-- ============================================================

do $$ begin
  create extension if not exists pgcrypto;
exception when others then null;
end $$;

-- ---------- 1. Fictional External Banks ----------

create table if not exists public.interbank_banks (
  id              uuid primary key default gen_random_uuid(),
  bank_code       text unique not null,
  name            text not null,
  short_name      text not null,
  routing_prefix  text not null,
  swift_code      text,
  supports_rtgs   boolean not null default true,
  supports_npsb   boolean not null default true,
  supports_beftn  boolean not null default true,
  is_active       boolean not null default true,
  is_simulated    boolean not null default true,
  created_at      timestamptz not null default now()
);

create index if not exists ib_banks_active_idx on public.interbank_banks(is_active);
create index if not exists ib_banks_name_idx on public.interbank_banks(name);

insert into public.interbank_banks (
  bank_code, name, short_name, routing_prefix, swift_code,
  supports_rtgs, supports_npsb, supports_beftn, is_active, is_simulated
) values
  ('SHAP', 'Shapla Horizon Bank (Simulated)',   'Shapla Horizon',  '810', 'SHAPBDDH', true,  true,  true,  true, true),
  ('SUND', 'Sundarban Apex Bank (Simulated)',   'Sundarban Apex',  '820', 'SUNDBDDH', true,  true,  true,  true, true),
  ('CHIT', 'Chitra River Bank (Simulated)',     'Chitra River',    '830', 'CHITBDDH', true,  true,  true,  true, true),
  ('BARI', 'Barind Commerce Bank (Simulated)',  'Barind Commerce', '840', 'BARIBDDH', true,  true,  true,  true, true),
  ('SANG', 'Sangu Valley Bank (Simulated)',     'Sangu Valley',    '850', 'SANGBDDH', false, true,  true,  true, true),
  ('LALB', 'Lalbagh Metro Bank (Simulated)',    'Lalbagh Metro',   '860', 'LALBBDDH', true,  true,  true,  true, true),
  ('NAVR', 'Navratna Digital Bank (Simulated)', 'Navratna Bank',   '870', 'NAVRBDDH', true,  true,  false, true, true),
  ('CORL', 'Coral Bay Islami Bank (Simulated)', 'Coral Bay',       '880', 'CORLBDDH', true,  true,  true,  true, true)
on conflict (bank_code) do update set
  name = excluded.name,
  short_name = excluded.short_name,
  routing_prefix = excluded.routing_prefix,
  swift_code = excluded.swift_code,
  supports_rtgs = excluded.supports_rtgs,
  supports_npsb = excluded.supports_npsb,
  supports_beftn = excluded.supports_beftn,
  is_active = excluded.is_active;

-- ---------- 2. Fictional External Recipient Accounts ----------

create table if not exists public.interbank_accounts (
  id                uuid primary key default gen_random_uuid(),
  bank_id           uuid not null references public.interbank_banks(id) on delete cascade,
  account_number    text not null,
  account_title     text not null,
  branch_name       text not null,
  routing_number    text not null,
  account_type      text not null default 'savings' check (account_type in ('savings', 'current', 'corporate')),
  currency          text not null default 'BDT' check (currency = 'BDT'),
  status            text not null default 'active' check (status in ('active', 'frozen', 'closed')),
  simulated_balance numeric(18,2) not null default 0.00 check (simulated_balance >= 0),
  accepts_rtgs      boolean not null default true,
  accepts_npsb      boolean not null default true,
  accepts_beftn     boolean not null default true,
  simulation_behavior text not null default 'normal' check (simulation_behavior in ('normal', 'always_fail', 'always_return')),
  created_at        timestamptz not null default now(),
  unique (bank_id, account_number)
);

create index if not exists ib_accounts_lookup_idx on public.interbank_accounts(bank_id, account_number);

-- Seed fictional recipient accounts (including normal, frozen, and deterministic failure/return test accounts)
insert into public.interbank_accounts (
  bank_id, account_number, account_title, branch_name, routing_number,
  account_type, status, simulated_balance, accepts_rtgs, accepts_npsb, accepts_beftn, simulation_behavior
)
select b.id, v.acc_no, v.title, v.branch, v.routing, v.acc_type, v.status, v.bal, v.rtgs, v.npsb, v.beftn, v.beh
from (values
  ('SHAP', 'SH1001002001', 'Tanvir Ahmed Chowdhury',     'Motijheel Corporate', '810271001', 'savings',   'active', 125000.00, true,  true,  true,  'normal'),
  ('SHAP', 'SH1001002002', 'Nusrat Jahan Mim',           'Banani Branch',       '810271002', 'current',   'active', 450000.00, true,  true,  true,  'normal'),
  ('SHAP', 'SH1001002999', 'Frozen Test Beneficiary',    'Dhanmondi Branch',    '810271003', 'savings',   'frozen', 10000.00,  true,  true,  true,  'normal'),
  ('SUND', 'SU2001003001', 'Mahmudul Hasan Arif',        'Khulna Main',         '820472001', 'savings',   'active', 82000.00,  true,  true,  true,  'normal'),
  ('SUND', 'SU2001003002', 'Padma Delta Traders Ltd',    'Agrabad Commercial',  '820152002', 'corporate', 'active', 950000.00, true,  true,  true,  'normal'),
  ('SUND', 'SU2001003888', 'Return Simulation Account',  'Barishal Sadar',      '820062003', 'savings',   'active', 5000.00,   true,  true,  true,  'always_return'),
  ('CHIT', 'CH3001004001', 'Farhana Yasmin',             'Sylhet Zindabazar',   '830913001', 'savings',   'active', 60000.00,  true,  true,  true,  'normal'),
  ('CHIT', 'CH3001004777', 'Decline Simulation Account', 'Uttara Sector 7',     '830273002', 'savings',   'active', 2000.00,   true,  true,  true,  'always_fail'),
  ('BARI', 'BA4001005001', 'Kamrul Islam Khan',          'Rajshahi Zero Point', '840814001', 'current',   'active', 180000.00, true,  true,  true,  'normal'),
  ('SANG', 'SA5001006001', 'Sadia Afrin',                'Chattogram GEC',      '850155001', 'savings',   'active', 42000.00,  false, true,  true,  'normal'),
  ('LALB', 'LA6001007001', 'Mehedi Hasan Shuvo',         'Mirpur 10 Branch',    '860276001', 'savings',   'active', 95000.00,  true,  true,  true,  'normal'),
  ('NAVR', 'NA7001008001', 'Tasnim Tabassum',            'Gulshan Avenue',      '870277001', 'savings',   'active', 310000.00, true,  true,  false, 'normal'),
  ('CORL', 'CO8001009001', 'Ashraful Alam',              'Coxs Bazar Main',     '880228001', 'current',   'active', 240000.00, true,  true,  true,  'normal')
) as v(bank_code, acc_no, title, branch, routing, acc_type, status, bal, rtgs, npsb, beftn, beh)
join public.interbank_banks b on b.bank_code = v.bank_code
on conflict (bank_id, account_number) do update set
  account_title = excluded.account_title,
  branch_name = excluded.branch_name,
  routing_number = excluded.routing_number,
  status = excluded.status,
  accepts_rtgs = excluded.accepts_rtgs,
  accepts_npsb = excluded.accepts_npsb,
  accepts_beftn = excluded.accepts_beftn,
  simulation_behavior = excluded.simulation_behavior;

-- ---------- 3. BEFTN Clearing Batches ----------

create table if not exists public.interbank_batches (
  id            uuid primary key default gen_random_uuid(),
  batch_number  text unique not null,
  rail          text not null default 'BEFTN' check (rail = 'BEFTN'),
  status        text not null default 'open' check (status in ('open', 'processing', 'completed', 'partially_failed')),
  total_count   integer not null default 0 check (total_count >= 0),
  total_amount  numeric(18,2) not null default 0.00 check (total_amount >= 0),
  total_fees    numeric(18,2) not null default 0.00 check (total_fees >= 0),
  processed_by  uuid references public.profiles(id),
  created_at    timestamptz not null default now(),
  processed_at  timestamptz
);

create index if not exists ib_batches_status_idx on public.interbank_batches(status, created_at desc);

-- ---------- 4. Interbank Transfers ----------

create table if not exists public.interbank_transfers (
  id                       uuid primary key default gen_random_uuid(),
  reference                text unique not null,
  sender_user_id           uuid not null references public.profiles(id),
  sender_account_id        uuid not null references public.accounts(id),
  destination_bank_id      uuid not null references public.interbank_banks(id),
  interbank_account_id     uuid references public.interbank_accounts(id),
  recipient_account_number text not null,
  recipient_name           text not null,
  routing_number           text not null,
  rail                     text not null check (rail in ('RTGS', 'NPSB', 'BEFTN')),
  transfer_amount          numeric(18,2) not null check (transfer_amount > 0),
  fee_amount               numeric(18,2) not null default 0.00 check (fee_amount >= 0),
  vat_amount               numeric(18,2) not null default 0.00 check (vat_amount >= 0),
  total_debit_amount       numeric(18,2) not null check (total_debit_amount > 0),
  currency                 text not null default 'BDT' check (currency = 'BDT'),
  purpose                  text not null,
  status                   text not null default 'pending'
                           check (status in ('pending', 'processing', 'successful', 'failed', 'returned', 'reversed')),
  batch_id                 uuid references public.interbank_batches(id),
  provider_name            text not null default 'SimulatorAdapter',
  provider_reference       text,
  idempotency_key          text not null,
  failure_reason           text,
  is_simulated             boolean not null default true,
  created_at               timestamptz not null default now(),
  completed_at             timestamptz
);

create unique index if not exists uniq_ib_idempotency
  on public.interbank_transfers(sender_user_id, idempotency_key);

create index if not exists ib_transfers_sender_idx
  on public.interbank_transfers(sender_user_id, created_at desc);

create index if not exists ib_transfers_status_idx
  on public.interbank_transfers(status, rail, created_at desc);

create index if not exists ib_transfers_batch_idx
  on public.interbank_transfers(batch_id);

-- ---------- 5. Immutable Interbank Transfer Events ----------

create table if not exists public.interbank_transfer_events (
  id              uuid primary key default gen_random_uuid(),
  transfer_id     uuid not null references public.interbank_transfers(id) on delete cascade,
  previous_status text,
  new_status      text not null,
  event_type      text not null,
  actor_user_id   uuid references public.profiles(id),
  message         text not null,
  metadata        jsonb not null default '{}'::jsonb,
  created_at      timestamptz not null default now()
);

create index if not exists ib_events_transfer_idx
  on public.interbank_transfer_events(transfer_id, created_at asc);

-- ---------- 6. Double-Entry Interbank Ledger Accounts ----------

create table if not exists public.interbank_ledger_accounts (
  id               uuid primary key default gen_random_uuid(),
  code             text unique not null,
  name             text not null,
  account_category text not null check (account_category in ('asset', 'liability', 'revenue', 'clearing')),
  normal_side      text not null check (normal_side in ('debit', 'credit')),
  currency         text not null default 'BDT' check (currency = 'BDT'),
  debit_total      numeric(18,2) not null default 0.00,
  credit_total     numeric(18,2) not null default 0.00,
  balance          numeric(18,2) not null default 0.00,
  created_at       timestamptz not null default now()
);

insert into public.interbank_ledger_accounts (code, name, account_category, normal_side) values
  ('IB-CUSTOMER-BRIDGE',   'Customer Account Debit Bridge',      'asset',     'debit'),
  ('IB-PENDING-HOLD',      'Pending Interbank Clearing Hold',    'clearing',  'credit'),
  ('IB-RTGS-CLEARING',     'RTGS Gross Settlement Clearing',     'clearing',  'credit'),
  ('IB-NPSB-CLEARING',     'NPSB Instant Switch Clearing',       'clearing',  'credit'),
  ('IB-BEFTN-CLEARING',    'BEFTN Batch Clearing Account',       'clearing',  'credit'),
  ('IB-NOSTRO-SETTLEMENT', 'External Bank Nostro Settlement',    'liability', 'credit'),
  ('IB-FEE-REVENUE',       'Interbank Transfer Fee Revenue',     'revenue',   'credit'),
  ('IB-VAT-PAYABLE',       'Interbank Fee VAT Payable (15%)',    'liability', 'credit')
on conflict (code) do nothing;

-- ---------- 7. Immutable Double-Entry Ledger Postings ----------

create table if not exists public.interbank_ledger_entries (
  id                uuid primary key default gen_random_uuid(),
  journal_group_id  uuid not null,
  transfer_id       uuid references public.interbank_transfers(id),
  batch_id          uuid references public.interbank_batches(id),
  ledger_account_id uuid not null references public.interbank_ledger_accounts(id),
  entry_side        text not null check (entry_side in ('debit', 'credit')),
  amount            numeric(18,2) not null check (amount > 0),
  description       text not null,
  created_at        timestamptz not null default now()
);

create index if not exists ib_ledger_entries_transfer_idx
  on public.interbank_ledger_entries(transfer_id, created_at asc);

create index if not exists ib_ledger_entries_journal_idx
  on public.interbank_ledger_entries(journal_group_id);

-- ---------- 8. Provider Adapter Logs ----------

create table if not exists public.interbank_provider_logs (
  id               uuid primary key default gen_random_uuid(),
  transfer_id      uuid references public.interbank_transfers(id) on delete cascade,
  adapter_name     text not null,
  operation        text not null,
  request_payload  jsonb not null default '{}'::jsonb,
  response_payload jsonb not null default '{}'::jsonb,
  status_code      text not null,
  latency_ms       integer not null default 0,
  created_at       timestamptz not null default now()
);

create index if not exists ib_provider_logs_transfer_idx
  on public.interbank_provider_logs(transfer_id, created_at desc);

-- ---------- 9. Interbank Reconciliation ----------

create table if not exists public.interbank_reconciliation (
  id                   uuid primary key default gen_random_uuid(),
  batch_id             uuid references public.interbank_batches(id),
  rail                 text not null check (rail in ('RTGS', 'NPSB', 'BEFTN', 'ALL')),
  reconciliation_date  date not null default current_date,
  expected_total       numeric(18,2) not null default 0.00,
  settled_total        numeric(18,2) not null default 0.00,
  pending_total        numeric(18,2) not null default 0.00,
  returned_total       numeric(18,2) not null default 0.00,
  fee_total            numeric(18,2) not null default 0.00,
  discrepancy_amount   numeric(18,2) not null default 0.00,
  status               text not null check (status in ('balanced', 'mismatch', 'resolved')),
  notes                text,
  checked_by           uuid references public.profiles(id),
  created_at           timestamptz not null default now()
);

create index if not exists ib_recon_date_idx
  on public.interbank_reconciliation(reconciliation_date desc, created_at desc);

-- ---------- 10. Additive Security PIN Store (Screen #7) ----------

create table if not exists public.interbank_security_pins (
  user_id         uuid primary key references public.profiles(id) on delete cascade,
  pin_hash        text not null,
  failed_attempts integer not null default 0,
  locked_until    timestamptz,
  updated_at      timestamptz not null default now()
);

-- ---------- 11. Row Level Security (Additive Tables Only) ----------

alter table public.interbank_banks           enable row level security;
alter table public.interbank_accounts        enable row level security;
alter table public.interbank_batches         enable row level security;
alter table public.interbank_transfers       enable row level security;
alter table public.interbank_transfer_events enable row level security;
alter table public.interbank_ledger_accounts enable row level security;
alter table public.interbank_ledger_entries  enable row level security;
alter table public.interbank_provider_logs   enable row level security;
alter table public.interbank_reconciliation  enable row level security;
alter table public.interbank_security_pins   enable row level security;

-- interbank_banks: readable by authenticated users; admin writes
drop policy if exists ib_banks_read on public.interbank_banks;
create policy ib_banks_read on public.interbank_banks
  for select using (auth.uid() is not null);

drop policy if exists ib_banks_write on public.interbank_banks;
create policy ib_banks_write on public.interbank_banks
  for all using (public.is_admin()) with check (public.is_admin());

-- interbank_accounts: admin read only (customers verify via ib_verify_recipient RPC)
drop policy if exists ib_accounts_admin_read on public.interbank_accounts;
create policy ib_accounts_admin_read on public.interbank_accounts
  for select using (public.is_admin());

-- interbank_transfers: owner or admin reads; NO client insert/update/delete
drop policy if exists ib_transfers_read on public.interbank_transfers;
create policy ib_transfers_read on public.interbank_transfers
  for select using (sender_user_id = auth.uid() or public.is_admin());

-- interbank_transfer_events: owner of parent transfer or admin reads
drop policy if exists ib_events_read on public.interbank_transfer_events;
create policy ib_events_read on public.interbank_transfer_events
  for select using (
    public.is_admin()
    or exists (
      select 1 from public.interbank_transfers t
      where t.id = transfer_id and t.sender_user_id = auth.uid()
    )
  );

-- interbank_batches, ledger, provider logs, reconciliation: admin read only
drop policy if exists ib_batches_admin_read on public.interbank_batches;
create policy ib_batches_admin_read on public.interbank_batches
  for select using (public.is_admin());

drop policy if exists ib_ledger_acc_admin_read on public.interbank_ledger_accounts;
create policy ib_ledger_acc_admin_read on public.interbank_ledger_accounts
  for select using (public.is_admin());

drop policy if exists ib_ledger_ent_admin_read on public.interbank_ledger_entries;
create policy ib_ledger_ent_admin_read on public.interbank_ledger_entries
  for select using (public.is_admin());

drop policy if exists ib_provider_logs_read on public.interbank_provider_logs;
create policy ib_provider_logs_read on public.interbank_provider_logs
  for select using (
    public.is_admin()
    or exists (
      select 1 from public.interbank_transfers t
      where t.id = transfer_id and t.sender_user_id = auth.uid()
    )
  );

drop policy if exists ib_recon_admin_read on public.interbank_reconciliation;
create policy ib_recon_admin_read on public.interbank_reconciliation
  for select using (public.is_admin());

-- interbank_security_pins: NO client policies; only accessible via SECURITY DEFINER RPCs.

-- ---------- 12. Internal Helper Functions ----------

create or replace function public.ib_gen_reference(p_rail text)
returns text
language sql
as $$
  select 'IB-' || upper(p_rail) || '-' || to_char(now(), 'YYYYMMDD') || '-' || upper(substr(md5(random()::text || clock_timestamp()::text), 1, 6));
$$;

create or replace function public.ib_post_ledger_entry(
  p_journal_group_id uuid,
  p_transfer_id      uuid,
  p_batch_id         uuid,
  p_account_code     text,
  p_side             text,
  p_amount           numeric,
  p_description      text
) returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_ledger public.interbank_ledger_accounts;
  v_amt    numeric(18,2) := round(p_amount, 2);
begin
  if v_amt <= 0 then
    return;
  end if;

  select * into v_ledger
  from public.interbank_ledger_accounts
  where code = p_account_code
  for update;

  if not found then
    raise exception 'ledger_account_missing'
      using errcode = 'P0001',
            hint    = format('Missing interbank ledger account %s.', p_account_code);
  end if;

  insert into public.interbank_ledger_entries (
    journal_group_id, transfer_id, batch_id, ledger_account_id, entry_side, amount, description
  ) values (
    p_journal_group_id, p_transfer_id, p_batch_id, v_ledger.id, p_side, v_amt, p_description
  );

  if p_side = 'debit' then
    update public.interbank_ledger_accounts
    set debit_total = debit_total + v_amt,
        balance = case
          when normal_side = 'debit' then (debit_total + v_amt) - credit_total
          else credit_total - (debit_total + v_amt)
        end
    where id = v_ledger.id;
  else
    update public.interbank_ledger_accounts
    set credit_total = credit_total + v_amt,
        balance = case
          when normal_side = 'debit' then debit_total - (credit_total + v_amt)
          else (credit_total + v_amt) - debit_total
        end
    where id = v_ledger.id;
  end if;
end;
$$;

-- ---------- 13. Public / Customer & Admin RPCs ----------

-- 13.1 List active fictional banks
create or replace function public.ib_list_banks(p_rail text default null)
returns setof public.interbank_banks
language plpgsql
security definer
set search_path = public
as $$
declare
  v_rail text := upper(trim(coalesce(p_rail, '')));
begin
  if auth.uid() is null then
    raise exception 'not_authenticated' using errcode = 'P0001';
  end if;

  return query
  select *
  from public.interbank_banks
  where is_active = true
    and (
      v_rail = ''
      or (v_rail = 'RTGS' and supports_rtgs)
      or (v_rail = 'NPSB' and supports_npsb)
      or (v_rail = 'BEFTN' and supports_beftn)
    )
  order by name asc;
end;
$$;

grant execute on function public.ib_list_banks(text) to authenticated;

-- 13.2 Fee quotation (authoritative BDT fees + 15% VAT on fee)
create or replace function public.ib_quote_fee(
  p_rail   text,
  p_amount numeric
) returns jsonb
language plpgsql
immutable
as $$
declare
  v_rail       text := upper(trim(coalesce(p_rail, '')));
  v_amt        numeric(18,2);
  v_fee        numeric(18,2);
  v_vat        numeric(18,2);
  v_total      numeric(18,2);
  v_min        numeric(18,2);
  v_max        numeric(18,2);
  v_eta        text;
begin
  if v_rail not in ('RTGS', 'NPSB', 'BEFTN') then
    raise exception 'ib_invalid_rail'
      using errcode = 'P0001',
            hint    = 'Transfer method must be RTGS, NPSB, or BEFTN.';
  end if;

  if p_amount is null or p_amount <= 0 or p_amount <> round(p_amount, 2) then
    raise exception 'ib_invalid_amount'
      using errcode = 'P0001',
            hint    = 'Enter a valid BDT amount with at most 2 decimal places.';
  end if;

  v_amt := round(p_amount, 2);

  if v_rail = 'RTGS' then
    v_min := 100000.00;
    v_max := 10000000.00;
    v_fee := 100.00;
    v_vat := 15.00;
    v_eta := 'Simulated individual gross settlement (Immediate / Same-day)';
  elsif v_rail = 'NPSB' then
    v_min := 10.00;
    v_max := 100000.00;
    v_fee := 10.00;
    v_vat := 1.50;
    v_eta := 'Simulated near-real-time switch settlement (Seconds)';
  else
    v_min := 1.00;
    v_max := 500000.00;
    v_fee := 0.00;
    v_vat := 0.00;
    v_eta := 'Queued for simulated BEFTN clearing batch';
  end if;

  if v_amt < v_min then
    raise exception 'ib_amount_below_min'
      using errcode = 'P0001',
            hint    = format('%s minimum transfer amount is ৳%s.', v_rail, to_char(v_min, 'FM999,999,990.00'));
  end if;

  if v_amt > v_max then
    raise exception 'ib_amount_above_max'
      using errcode = 'P0001',
            hint    = format('%s maximum transfer amount is ৳%s.', v_rail, to_char(v_max, 'FM999,999,990.00'));
  end if;

  v_total := v_amt + v_fee + v_vat;

  return jsonb_build_object(
    'rail', v_rail,
    'currency', 'BDT',
    'transfer_amount', v_amt,
    'fee_amount', v_fee,
    'vat_amount', v_vat,
    'total_debit_amount', v_total,
    'min_amount', v_min,
    'max_amount', v_max,
    'settlement_eta', v_eta
  );
end;
$$;

grant execute on function public.ib_quote_fee(text, numeric) to authenticated;

-- 13.3 Verify fictional external recipient account
create or replace function public.ib_verify_recipient(
  p_bank_id        uuid,
  p_account_number text,
  p_rail           text
) returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_bank   public.interbank_banks;
  v_acc    public.interbank_accounts;
  v_rail   text := upper(trim(coalesce(p_rail, '')));
  v_acc_no text := upper(regexp_replace(trim(coalesce(p_account_number, '')), '\s+', '', 'g'));
  v_masked text;
begin
  if auth.uid() is null then
    raise exception 'not_authenticated' using errcode = 'P0001';
  end if;

  if v_rail not in ('RTGS', 'NPSB', 'BEFTN') then
    raise exception 'ib_invalid_rail' using errcode = 'P0001';
  end if;

  select * into v_bank
  from public.interbank_banks
  where id = p_bank_id and is_active = true;

  if not found then
    raise exception 'ib_bank_not_found'
      using errcode = 'P0001',
            hint    = 'Selected external bank is invalid or inactive.';
  end if;

  if (v_rail = 'RTGS' and not v_bank.supports_rtgs)
     or (v_rail = 'NPSB' and not v_bank.supports_npsb)
     or (v_rail = 'BEFTN' and not v_bank.supports_beftn) then
    raise exception 'ib_rail_not_supported'
      using errcode = 'P0001',
            hint    = format('%s does not support %s transfers.', v_bank.short_name, v_rail);
  end if;

  select * into v_acc
  from public.interbank_accounts
  where bank_id = v_bank.id and account_number = v_acc_no;

  if not found then
    raise exception 'ib_recipient_not_found'
      using errcode = 'P0001',
            hint    = 'No simulated recipient account found at that bank.';
  end if;

  if v_acc.status <> 'active' then
    raise exception 'ib_recipient_inactive'
      using errcode = 'P0001',
            hint    = format('Recipient account is %s and cannot receive transfers.', v_acc.status);
  end if;

  if (v_rail = 'RTGS' and not v_acc.accepts_rtgs)
     or (v_rail = 'NPSB' and not v_acc.accepts_npsb)
     or (v_rail = 'BEFTN' and not v_acc.accepts_beftn) then
    raise exception 'ib_recipient_rail_ineligible'
      using errcode = 'P0001',
            hint    = format('Recipient account does not accept %s transfers.', v_rail);
  end if;

  if length(v_acc.account_number) > 4 then
    v_masked := repeat('•', length(v_acc.account_number) - 4) || right(v_acc.account_number, 4);
  else
    v_masked := '••••' || v_acc.account_number;
  end if;

  return jsonb_build_object(
    'interbank_account_id', v_acc.id,
    'bank_id', v_bank.id,
    'bank_name', v_bank.name,
    'bank_short_name', v_bank.short_name,
    'bank_code', v_bank.bank_code,
    'account_number', v_acc.account_number,
    'masked_account_number', v_masked,
    'account_title', v_acc.account_title,
    'branch_name', v_acc.branch_name,
    'routing_number', v_acc.routing_number,
    'account_type', v_acc.account_type,
    'status', v_acc.status,
    'simulation_behavior', v_acc.simulation_behavior,
    'verified', true,
    'is_simulated', true
  );
end;
$$;

grant execute on function public.ib_verify_recipient(uuid, text, text) to authenticated;

-- 13.4 Interbank Security PIN Setup & Verification (Screen #7)
create or replace function public.ib_has_pin()
returns boolean
language plpgsql
security definer
set search_path = public
as $$
begin
  if auth.uid() is null then
    raise exception 'not_authenticated' using errcode = 'P0001';
  end if;

  return exists (
    select 1 from public.interbank_security_pins where user_id = auth.uid()
  );
end;
$$;

grant execute on function public.ib_has_pin() to authenticated;

create or replace function public.ib_set_pin(p_pin text)
returns boolean
language plpgsql
security definer
set search_path = public, extensions
as $$
declare
  v_clean text := trim(coalesce(p_pin, ''));
begin
  if auth.uid() is null then
    raise exception 'not_authenticated' using errcode = 'P0001';
  end if;

  if v_clean !~ '^\d{4,6}$' then
    raise exception 'ib_invalid_pin_format'
      using errcode = 'P0001',
            hint    = 'PIN must be 4 to 6 numeric digits.';
  end if;

  insert into public.interbank_security_pins (user_id, pin_hash, failed_attempts, locked_until, updated_at)
  values (auth.uid(), crypt(v_clean, gen_salt('bf', 8)), 0, null, now())
  on conflict (user_id) do update set
    pin_hash = excluded.pin_hash,
    failed_attempts = 0,
    locked_until = null,
    updated_at = now();

  return true;
end;
$$;

grant execute on function public.ib_set_pin(text) to authenticated;

create or replace function public.ib_verify_pin_internal(p_user_id uuid, p_pin text)
returns void
language plpgsql
security definer
set search_path = public, extensions
as $$
declare
  v_row   public.interbank_security_pins;
  v_clean text := trim(coalesce(p_pin, ''));
begin
  select * into v_row
  from public.interbank_security_pins
  where user_id = p_user_id
  for update;

  if not found then
    raise exception 'ib_pin_not_set'
      using errcode = 'P0001',
            hint    = 'Please set your Interbank PIN before authorizing a transfer.';
  end if;

  if v_row.locked_until is not null and v_row.locked_until > now() then
    raise exception 'ib_pin_locked'
      using errcode = 'P0001',
            hint    = 'Too many incorrect PIN attempts. Try again in a few minutes.';
  end if;

  if v_clean = '' or v_row.pin_hash <> crypt(v_clean, v_row.pin_hash) then
    update public.interbank_security_pins
    set failed_attempts = failed_attempts + 1,
        locked_until = case when failed_attempts + 1 >= 5 then now() + interval '5 minutes' else null end,
        updated_at = now()
    where user_id = p_user_id;

    raise exception 'ib_invalid_pin'
      using errcode = 'P0001',
            hint    = 'Incorrect Interbank PIN.';
  end if;

  update public.interbank_security_pins
  set failed_attempts = 0,
      locked_until = null,
      updated_at = now()
  where user_id = p_user_id;
end;
$$;

-- 13.5 Initiate Interbank Transfer (Atomic Debit + Pending Transfer + Double-Entry Hold)
create or replace function public.ib_initiate_transfer(
  p_bank_id                  uuid,
  p_recipient_account_number text,
  p_rail                     text,
  p_amount                   numeric,
  p_purpose                  text,
  p_pin                      text,
  p_idempotency_key          text,
  p_provider_name            text default 'SimulatorAdapter'
) returns public.interbank_transfers
language plpgsql
security definer
set search_path = public, extensions
as $$
declare
  v_user_id      uuid := auth.uid();
  v_existing     public.interbank_transfers;
  v_sender       public.accounts;
  v_bank         public.interbank_banks;
  v_recip        public.interbank_accounts;
  v_quote        jsonb;
  v_rail         text := upper(trim(coalesce(p_rail, '')));
  v_acc_no       text := upper(regexp_replace(trim(coalesce(p_recipient_account_number, '')), '\s+', '', 'g'));
  v_purpose      text := trim(coalesce(p_purpose, ''));
  v_idem         text := trim(coalesce(p_idempotency_key, ''));
  v_amt          numeric(18,2);
  v_fee          numeric(18,2);
  v_vat          numeric(18,2);
  v_total_debit  numeric(18,2);
  v_ref          text;
  v_batch_id     uuid;
  v_batch_no     text;
  v_transfer     public.interbank_transfers;
  v_journal_id   uuid := gen_random_uuid();
begin
  if v_user_id is null then
    raise exception 'not_authenticated' using errcode = 'P0001';
  end if;

  if v_idem = '' then
    raise exception 'ib_missing_idempotency_key'
      using errcode = 'P0001',
            hint    = 'Idempotency key is required.';
  end if;

  -- 0. Idempotency check (return previously created row if already submitted)
  select * into v_existing
  from public.interbank_transfers
  where sender_user_id = v_user_id and idempotency_key = v_idem;

  if found then
    return v_existing;
  end if;

  -- 1. Verify Interbank PIN server-side
  perform public.ib_verify_pin_internal(v_user_id, p_pin);

  -- 2. Validate purpose
  if length(v_purpose) < 2 or length(v_purpose) > 120 then
    raise exception 'ib_invalid_purpose'
      using errcode = 'P0001',
            hint    = 'Transfer purpose must be between 2 and 120 characters.';
  end if;

  -- 3. Authoritative fee & limit quote
  v_quote := public.ib_quote_fee(v_rail, p_amount);
  v_amt         := (v_quote->>'transfer_amount')::numeric(18,2);
  v_fee         := (v_quote->>'fee_amount')::numeric(18,2);
  v_vat         := (v_quote->>'vat_amount')::numeric(18,2);
  v_total_debit := (v_quote->>'total_debit_amount')::numeric(18,2);

  -- 4. Validate destination bank & fictional recipient account
  select * into v_bank
  from public.interbank_banks
  where id = p_bank_id and is_active = true;

  if not found then
    raise exception 'ib_bank_not_found' using errcode = 'P0001';
  end if;

  if (v_rail = 'RTGS' and not v_bank.supports_rtgs)
     or (v_rail = 'NPSB' and not v_bank.supports_npsb)
     or (v_rail = 'BEFTN' and not v_bank.supports_beftn) then
    raise exception 'ib_rail_not_supported' using errcode = 'P0001';
  end if;

  select * into v_recip
  from public.interbank_accounts
  where bank_id = v_bank.id and account_number = v_acc_no;

  if not found then
    raise exception 'ib_recipient_not_found' using errcode = 'P0001';
  end if;

  if v_recip.status <> 'active' then
    raise exception 'ib_recipient_inactive' using errcode = 'P0001';
  end if;

  if (v_rail = 'RTGS' and not v_recip.accepts_rtgs)
     or (v_rail = 'NPSB' and not v_recip.accepts_npsb)
     or (v_rail = 'BEFTN' and not v_recip.accepts_beftn) then
    raise exception 'ib_recipient_rail_ineligible' using errcode = 'P0001';
  end if;

  -- 5. Lock sender SmartBank account row FOR UPDATE (read/debit public.accounts safely)
  select * into v_sender
  from public.accounts
  where user_id = v_user_id
  for update;

  if not found then
    raise exception 'no_account'
      using errcode = 'P0001',
            hint    = 'No SmartBank account linked to your profile.';
  end if;

  if v_sender.status <> 'active' then
    raise exception 'account_inactive'
      using errcode = 'P0001',
            hint    = format('Your SmartBank account is %s.', v_sender.status);
  end if;

  if v_sender.balance < v_total_debit then
    raise exception 'insufficient_balance'
      using errcode = 'P0001',
            hint    = format('Insufficient balance. Total debit including charges is ৳%s.', to_char(v_total_debit, 'FM999,999,990.00'));
  end if;

  -- 6. Debit sender SmartBank account atomically
  update public.accounts
  set balance = balance - v_total_debit
  where id = v_sender.id;

  -- 7. For BEFTN, attach to current open BEFTN batch (or create one)
  if v_rail = 'BEFTN' then
    select id into v_batch_id
    from public.interbank_batches
    where rail = 'BEFTN' and status = 'open'
    order by created_at desc
    limit 1
    for update;

    if not found then
      v_batch_no := 'BEFTN-' || to_char(now(), 'YYYYMMDD-HH24MISS') || '-' || upper(substr(md5(random()::text), 1, 4));
      insert into public.interbank_batches (batch_number, rail, status, total_count, total_amount, total_fees)
      values (v_batch_no, 'BEFTN', 'open', 0, 0.00, 0.00)
      returning id into v_batch_id;
    end if;

    update public.interbank_batches
    set total_count = total_count + 1,
        total_amount = total_amount + v_amt,
        total_fees = total_fees + v_fee + v_vat
    where id = v_batch_id;
  end if;

  v_ref := public.ib_gen_reference(v_rail);

  -- 8. Insert interbank transfer record in 'pending' state
  insert into public.interbank_transfers (
    reference, sender_user_id, sender_account_id, destination_bank_id, interbank_account_id,
    recipient_account_number, recipient_name, routing_number, rail,
    transfer_amount, fee_amount, vat_amount, total_debit_amount, currency, purpose,
    status, batch_id, provider_name, idempotency_key, is_simulated
  ) values (
    v_ref, v_user_id, v_sender.id, v_bank.id, v_recip.id,
    v_recip.account_number, v_recip.account_title, v_recip.routing_number, v_rail,
    v_amt, v_fee, v_vat, v_total_debit, 'BDT', v_purpose,
    'pending', v_batch_id, coalesce(nullif(trim(p_provider_name), ''), 'SimulatorAdapter'), v_idem, true
  )
  returning * into v_transfer;

  -- 9. Immutable event log
  insert into public.interbank_transfer_events (
    transfer_id, previous_status, new_status, event_type, actor_user_id, message, metadata
  ) values (
    v_transfer.id, null, 'pending', 'transfer.initiated', v_user_id,
    format('Simulated %s transfer initiated to %s (%s). Funds debited and held.', v_rail, v_recip.account_title, v_bank.short_name),
    jsonb_build_object(
      'reference', v_ref,
      'rail', v_rail,
      'transfer_amount', v_amt,
      'fee_amount', v_fee,
      'vat_amount', v_vat,
      'total_debit_amount', v_total_debit,
      'batch_id', v_batch_id
    )
  );

  -- 10. Balanced double-entry accounting postings (Debits == Credits)
  perform public.ib_post_ledger_entry(
    v_journal_id, v_transfer.id, v_batch_id, 'IB-CUSTOMER-BRIDGE', 'debit', v_total_debit,
    format('Debit sender %s for %s (%s)', v_sender.account_number, v_ref, v_rail)
  );
  perform public.ib_post_ledger_entry(
    v_journal_id, v_transfer.id, v_batch_id, 'IB-PENDING-HOLD', 'credit', v_amt,
    format('Hold principal for %s', v_ref)
  );
  if v_fee > 0 then
    perform public.ib_post_ledger_entry(
      v_journal_id, v_transfer.id, v_batch_id, 'IB-FEE-REVENUE', 'credit', v_fee,
      format('Fee revenue for %s', v_ref)
    );
  end if;
  if v_vat > 0 then
    perform public.ib_post_ledger_entry(
      v_journal_id, v_transfer.id, v_batch_id, 'IB-VAT-PAYABLE', 'credit', v_vat,
      format('VAT on fee for %s', v_ref)
    );
  end if;

  -- 11. Provider adapter log
  insert into public.interbank_provider_logs (
    transfer_id, adapter_name, operation, request_payload, response_payload, status_code, latency_ms
  ) values (
    v_transfer.id, v_transfer.provider_name, 'initiateTransfer',
    jsonb_build_object('rail', v_rail, 'bank_code', v_bank.bank_code, 'account', v_recip.account_number, 'amount', v_amt),
    jsonb_build_object('accepted', true, 'reference', v_ref, 'status', 'pending', 'simulated', true),
    '202_ACCEPTED', 12
  );

  -- 12. User notification (leaving notifications schema untouched)
  insert into public.notifications (user_id, title, message, related_transaction_id)
  values (
    v_user_id,
    format('Simulated %s Transfer Initiated', v_rail),
    format('৳%s debited for simulated %s transfer to %s (%s). Ref: %s',
           to_char(v_total_debit, 'FM999,999,990.00'), v_rail, v_recip.account_title, v_bank.short_name, v_ref),
    null
  );

  return v_transfer;
end;
$$;

grant execute on function public.ib_initiate_transfer(uuid, text, text, numeric, text, text, text, text) to authenticated;

-- 13.6 Rail Simulation Execution (RTGS / NPSB / Outcome transitions & Reversals)
create or replace function public.ib_execute_simulation(
  p_transfer_id uuid,
  p_outcome     text default null, -- null = auto based on recipient behavior; or 'processing'|'successful'|'failed'|'returned'|'reversed'
  p_reason      text default null
) returns public.interbank_transfers
language plpgsql
security definer
set search_path = public
as $$
declare
  v_caller_id      uuid := auth.uid();
  v_is_admin       boolean := public.is_admin();
  v_tx             public.interbank_transfers;
  v_recip          public.interbank_accounts;
  v_bank           public.interbank_banks;
  v_sender         public.accounts;
  v_target_outcome text := lower(trim(coalesce(p_outcome, '')));
  v_clearing_code  text;
  v_prev_status    text;
  v_journal_1      uuid := gen_random_uuid();
  v_journal_2      uuid := gen_random_uuid();
  v_provider_ref   text;
  v_msg            text;
begin
  if v_caller_id is null then
    raise exception 'not_authenticated' using errcode = 'P0001';
  end if;

  select * into v_tx
  from public.interbank_transfers
  where id = p_transfer_id
  for update;

  if not found then
    raise exception 'ib_transfer_not_found' using errcode = 'P0001';
  end if;

  if not v_is_admin and v_tx.sender_user_id <> v_caller_id then
    raise exception 'not_authorized' using errcode = 'P0001';
  end if;

  if v_tx.rail = 'RTGS' then
    v_clearing_code := 'IB-RTGS-CLEARING';
  elsif v_tx.rail = 'NPSB' then
    v_clearing_code := 'IB-NPSB-CLEARING';
  else
    v_clearing_code := 'IB-BEFTN-CLEARING';
  end if;

  select * into v_bank from public.interbank_banks where id = v_tx.destination_bank_id;
  select * into v_recip from public.interbank_accounts where id = v_tx.interbank_account_id for update;

  -- Determine automatic outcome if not explicitly supplied
  if v_target_outcome = '' then
    if v_recip.simulation_behavior = 'always_fail' then
      v_target_outcome := 'failed';
    elsif v_recip.simulation_behavior = 'always_return' then
      v_target_outcome := 'returned';
    else
      v_target_outcome := 'successful';
    end if;
  end if;

  if v_target_outcome not in ('processing', 'successful', 'failed', 'returned', 'reversed') then
    raise exception 'ib_invalid_outcome'
      using errcode = 'P0001',
            hint    = 'Outcome must be processing, successful, failed, returned, or reversed.';
  end if;

  -- Reversal path: only from 'successful', admin-only (or simulation test if caller owns simulated transfer? Restrict post-settlement reversal to admin for strict governance)
  if v_target_outcome = 'reversed' then
    if not v_is_admin then
      raise exception 'not_authorized'
        using errcode = 'P0001',
              hint    = 'Only administrators can execute post-settlement reversals.';
    end if;

    if v_tx.status <> 'successful' then
      raise exception 'ib_invalid_state_transition'
        using errcode = 'P0001',
              hint    = 'Only successful transfers can be reversed.';
    end if;

    select * into v_sender from public.accounts where id = v_tx.sender_account_id for update;

    -- Refund full debit to sender SmartBank account
    update public.accounts
    set balance = balance + v_tx.total_debit_amount
    where id = v_sender.id;

    -- Reverse fictional external account credit
    if v_recip.id is not null then
      update public.interbank_accounts
      set simulated_balance = greatest(0.00, simulated_balance - v_tx.transfer_amount)
      where id = v_recip.id;
    end if;

    v_prev_status := v_tx.status;
    v_msg := coalesce(nullif(trim(p_reason), ''), 'Post-settlement interbank reversal executed (Simulated)');

    update public.interbank_transfers
    set status = 'reversed',
        failure_reason = v_msg,
        completed_at = now()
    where id = v_tx.id
    returning * into v_tx;

    -- Balanced reversal ledger entries
    perform public.ib_post_ledger_entry(
      v_journal_1, v_tx.id, v_tx.batch_id, 'IB-NOSTRO-SETTLEMENT', 'debit', v_tx.transfer_amount,
      format('Reverse settlement for %s', v_tx.reference)
    );
    if v_tx.fee_amount > 0 then
      perform public.ib_post_ledger_entry(
        v_journal_1, v_tx.id, v_tx.batch_id, 'IB-FEE-REVENUE', 'debit', v_tx.fee_amount,
        format('Refund fee for reversed %s', v_tx.reference)
      );
    end if;
    if v_tx.vat_amount > 0 then
      perform public.ib_post_ledger_entry(
        v_journal_1, v_tx.id, v_tx.batch_id, 'IB-VAT-PAYABLE', 'debit', v_tx.vat_amount,
        format('Refund VAT for reversed %s', v_tx.reference)
      );
    end if;
    perform public.ib_post_ledger_entry(
      v_journal_1, v_tx.id, v_tx.batch_id, 'IB-CUSTOMER-BRIDGE', 'credit', v_tx.total_debit_amount,
      format('Credit sender refund for %s', v_tx.reference)
    );

    insert into public.interbank_transfer_events (
      transfer_id, previous_status, new_status, event_type, actor_user_id, message
    ) values (
      v_tx.id, v_prev_status, 'reversed', 'transfer.reversed', v_caller_id, v_msg
    );

    insert into public.interbank_provider_logs (
      transfer_id, adapter_name, operation, request_payload, response_payload, status_code, latency_ms
    ) values (
      v_tx.id, v_tx.provider_name, 'reverseTransfer',
      jsonb_build_object('reference', v_tx.reference, 'reason', v_msg),
      jsonb_build_object('status', 'reversed', 'refunded_amount', v_tx.total_debit_amount),
      '200_REVERSED', 18
    );

    insert into public.notifications (user_id, title, message, related_transaction_id)
    values (
      v_tx.sender_user_id,
      format('Simulated %s Transfer Reversed', v_tx.rail),
      format('Transfer %s was reversed (%s). ৳%s refunded to your account.',
             v_tx.reference, v_msg, to_char(v_tx.total_debit_amount, 'FM999,999,990.00')),
      null
    );

    return v_tx;
  end if;

  -- Forward rail simulation transitions require status in ('pending', 'processing')
  if v_tx.status not in ('pending', 'processing') then
    raise exception 'ib_invalid_state_transition'
      using errcode = 'P0001',
            hint    = format('Transfer is already in terminal state (%s).', v_tx.status);
  end if;

  -- Step 1: If still 'pending', move funds from IB-PENDING-HOLD -> IB-<RAIL>-CLEARING
  if v_tx.status = 'pending' then
    perform public.ib_post_ledger_entry(
      v_journal_1, v_tx.id, v_tx.batch_id, 'IB-PENDING-HOLD', 'debit', v_tx.transfer_amount,
      format('Move %s to %s clearing', v_tx.reference, v_tx.rail)
    );
    perform public.ib_post_ledger_entry(
      v_journal_1, v_tx.id, v_tx.batch_id, v_clearing_code, 'credit', v_tx.transfer_amount,
      format('Enter %s clearing for %s', v_tx.rail, v_tx.reference)
    );

    update public.interbank_transfers
    set status = 'processing'
    where id = v_tx.id
    returning * into v_tx;

    insert into public.interbank_transfer_events (
      transfer_id, previous_status, new_status, event_type, actor_user_id, message
    ) values (
      v_tx.id, 'pending', 'processing', 'transfer.processing', v_caller_id,
      format('Entered simulated %s clearing pipeline.', v_tx.rail)
    );

    if v_target_outcome = 'processing' then
      return v_tx;
    end if;
  end if;

  -- Step 2: Terminal transition from 'processing' -> 'successful' | 'failed' | 'returned'
  v_provider_ref := 'SIM-' || v_tx.rail || '-' || upper(substr(md5(random()::text || clock_timestamp()::text), 1, 10));

  if v_target_outcome = 'successful' then
    -- Credit fictional external account & settle Nostro
    if v_recip.id is not null then
      update public.interbank_accounts
      set simulated_balance = simulated_balance + v_tx.transfer_amount
      where id = v_recip.id;
    end if;

    perform public.ib_post_ledger_entry(
      v_journal_2, v_tx.id, v_tx.batch_id, v_clearing_code, 'debit', v_tx.transfer_amount,
      format('Clear %s settlement for %s', v_tx.rail, v_tx.reference)
    );
    perform public.ib_post_ledger_entry(
      v_journal_2, v_tx.id, v_tx.batch_id, 'IB-NOSTRO-SETTLEMENT', 'credit', v_tx.transfer_amount,
      format('Settle %s with %s', v_tx.reference, coalesce(v_bank.short_name, 'External Bank'))
    );

    update public.interbank_transfers
    set status = 'successful',
        provider_reference = v_provider_ref,
        completed_at = now()
    where id = v_tx.id
    returning * into v_tx;

    insert into public.interbank_transfer_events (
      transfer_id, previous_status, new_status, event_type, actor_user_id, message, metadata
    ) values (
      v_tx.id, 'processing', 'successful', 'transfer.settled', v_caller_id,
      format('Simulated %s settlement completed with %s.', v_tx.rail, coalesce(v_bank.short_name, 'External Bank')),
      jsonb_build_object('provider_reference', v_provider_ref)
    );

    insert into public.interbank_provider_logs (
      transfer_id, adapter_name, operation, request_payload, response_payload, status_code, latency_ms
    ) values (
      v_tx.id, v_tx.provider_name, 'settleTransfer',
      jsonb_build_object('reference', v_tx.reference, 'rail', v_tx.rail),
      jsonb_build_object('status', 'successful', 'provider_reference', v_provider_ref, 'simulated', true),
      '200_SETTLED', case when v_tx.rail = 'NPSB' then 340 when v_tx.rail = 'RTGS' then 480 else 650 end
    );

    insert into public.notifications (user_id, title, message, related_transaction_id)
    values (
      v_tx.sender_user_id,
      format('Simulated %s Transfer Successful', v_tx.rail),
      format('৳%s settled to %s (%s). Ref: %s',
             to_char(v_tx.transfer_amount, 'FM999,999,990.00'), v_tx.recipient_name, coalesce(v_bank.short_name, 'External Bank'), v_tx.reference),
      null
    );
  else
    -- 'failed' or 'returned': refund total debit to sender SmartBank account
    select * into v_sender from public.accounts where id = v_tx.sender_account_id for update;

    update public.accounts
    set balance = balance + v_tx.total_debit_amount
    where id = v_sender.id;

    v_msg := coalesce(
      nullif(trim(p_reason), ''),
      case when v_target_outcome = 'returned'
        then format('Simulated %s return from %s (Beneficiary bank returned funds)', v_tx.rail, coalesce(v_bank.short_name, 'External Bank'))
        else format('Simulated %s rejection by receiving switch', v_tx.rail)
      end
    );

    -- Balanced reversal from clearing/fee/vat back to IB-CUSTOMER-BRIDGE
    perform public.ib_post_ledger_entry(
      v_journal_2, v_tx.id, v_tx.batch_id, v_clearing_code, 'debit', v_tx.transfer_amount,
      format('Release %s clearing for %s (%s)', v_tx.rail, v_tx.reference, v_target_outcome)
    );
    if v_tx.fee_amount > 0 then
      perform public.ib_post_ledger_entry(
        v_journal_2, v_tx.id, v_tx.batch_id, 'IB-FEE-REVENUE', 'debit', v_tx.fee_amount,
        format('Refund fee for %s %s', v_target_outcome, v_tx.reference)
      );
    end if;
    if v_tx.vat_amount > 0 then
      perform public.ib_post_ledger_entry(
        v_journal_2, v_tx.id, v_tx.batch_id, 'IB-VAT-PAYABLE', 'debit', v_tx.vat_amount,
        format('Refund VAT for %s %s', v_target_outcome, v_tx.reference)
      );
    end if;
    perform public.ib_post_ledger_entry(
      v_journal_2, v_tx.id, v_tx.batch_id, 'IB-CUSTOMER-BRIDGE', 'credit', v_tx.total_debit_amount,
      format('Refund customer for %s %s', v_target_outcome, v_tx.reference)
    );

    update public.interbank_transfers
    set status = v_target_outcome,
        provider_reference = v_provider_ref,
        failure_reason = v_msg,
        completed_at = now()
    where id = v_tx.id
    returning * into v_tx;

    insert into public.interbank_transfer_events (
      transfer_id, previous_status, new_status, event_type, actor_user_id, message, metadata
    ) values (
      v_tx.id, 'processing', v_target_outcome, 'transfer.' || v_target_outcome, v_caller_id, v_msg,
      jsonb_build_object('refunded_amount', v_tx.total_debit_amount, 'provider_reference', v_provider_ref)
    );

    insert into public.interbank_provider_logs (
      transfer_id, adapter_name, operation, request_payload, response_payload, status_code, latency_ms
    ) values (
      v_tx.id, v_tx.provider_name, 'settleTransfer',
      jsonb_build_object('reference', v_tx.reference, 'rail', v_tx.rail),
      jsonb_build_object('status', v_target_outcome, 'reason', v_msg, 'refunded_amount', v_tx.total_debit_amount),
      case when v_target_outcome = 'returned' then '422_RETURNED' else '502_FAILED' end, 220
    );

    insert into public.notifications (user_id, title, message, related_transaction_id)
    values (
      v_tx.sender_user_id,
      format('Simulated %s Transfer %s', v_tx.rail, initcap(v_target_outcome)),
      format('Transfer %s %s. ৳%s has been refunded to your SmartBank account.',
             v_tx.reference, v_target_outcome, to_char(v_tx.total_debit_amount, 'FM999,999,990.00')),
      null
    );
  end if;

  return v_tx;
end;
$$;

grant execute on function public.ib_execute_simulation(uuid, text, text) to authenticated;

-- 13.7 BEFTN Batch Processor (Admin or owner-batch simulation)
create or replace function public.ib_process_beftn_batch(p_batch_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_caller_id    uuid := auth.uid();
  v_batch        public.interbank_batches;
  v_tx           public.interbank_transfers;
  v_settled_cnt  integer := 0;
  v_fail_cnt     integer := 0;
  v_settled_amt  numeric(18,2) := 0.00;
  v_returned_amt numeric(18,2) := 0.00;
  v_fee_amt      numeric(18,2) := 0.00;
  v_batch_status text;
  v_recon_id     uuid;
begin
  if v_caller_id is null then
    raise exception 'not_authenticated' using errcode = 'P0001';
  end if;

  -- Admin only for full clearing batch execution (or if caller owns every transfer in batch for simulation testing)
  if not public.is_admin() and exists (
    select 1 from public.interbank_transfers
    where batch_id = p_batch_id and sender_user_id <> v_caller_id
  ) then
    raise exception 'not_authorized'
      using errcode = 'P0001',
            hint    = 'Only administrators can process multi-user BEFTN clearing batches.';
  end if;

  select * into v_batch
  from public.interbank_batches
  where id = p_batch_id
  for update;

  if not found then
    raise exception 'ib_batch_not_found' using errcode = 'P0001';
  end if;

  if v_batch.status not in ('open', 'processing') then
    raise exception 'ib_batch_already_processed'
      using errcode = 'P0001',
            hint    = format('Batch %s is already %s.', v_batch.batch_number, v_batch.status);
  end if;

  update public.interbank_batches
  set status = 'processing'
  where id = v_batch.id;

  for v_tx in
    select * from public.interbank_transfers
    where batch_id = v_batch.id and status in ('pending', 'processing')
    order by created_at asc
    for update
  loop
    v_tx := public.ib_execute_simulation(v_tx.id, null, null);
    if v_tx.status = 'successful' then
      v_settled_cnt := v_settled_cnt + 1;
      v_settled_amt := v_settled_amt + v_tx.transfer_amount;
      v_fee_amt     := v_fee_amt + v_tx.fee_amount + v_tx.vat_amount;
    else
      v_fail_cnt     := v_fail_cnt + 1;
      v_returned_amt := v_returned_amt + v_tx.transfer_amount;
    end if;
  end loop;

  v_batch_status := case
    when v_fail_cnt = 0 then 'completed'
    when v_settled_cnt > 0 then 'partially_failed'
    else 'partially_failed'
  end;

  update public.interbank_batches
  set status = v_batch_status,
      processed_by = v_caller_id,
      processed_at = now()
  where id = v_batch.id
  returning * into v_batch;

  -- Record batch reconciliation snapshot
  insert into public.interbank_reconciliation (
    batch_id, rail, reconciliation_date, expected_total, settled_total,
    pending_total, returned_total, fee_total, discrepancy_amount, status, notes, checked_by
  ) values (
    v_batch.id, 'BEFTN', current_date,
    v_batch.total_amount, v_settled_amt, 0.00, v_returned_amt, v_fee_amt,
    v_batch.total_amount - (v_settled_amt + v_returned_amt),
    case when v_batch.total_amount = (v_settled_amt + v_returned_amt) then 'balanced' else 'mismatch' end,
    format('Batch %s processed: %s settled, %s returned/failed.', v_batch.batch_number, v_settled_cnt, v_fail_cnt),
    v_caller_id
  )
  returning id into v_recon_id;

  return jsonb_build_object(
    'batch_id', v_batch.id,
    'batch_number', v_batch.batch_number,
    'status', v_batch.status,
    'settled_count', v_settled_cnt,
    'failed_or_returned_count', v_fail_cnt,
    'settled_amount', v_settled_amt,
    'returned_amount', v_returned_amt,
    'reconciliation_id', v_recon_id
  );
end;
$$;

grant execute on function public.ib_process_beftn_batch(uuid) to authenticated;

-- 13.8 Global / Rail Accounting Reconciliation Check (Admin)
create or replace function public.ib_reconcile_ledger(p_rail text default 'ALL')
returns public.interbank_reconciliation
language plpgsql
security definer
set search_path = public
as $$
declare
  v_rail           text := upper(trim(coalesce(p_rail, 'ALL')));
  v_bridge_bal     numeric(18,2);
  v_credit_sum     numeric(18,2);
  v_settled        numeric(18,2);
  v_pending        numeric(18,2);
  v_returned       numeric(18,2);
  v_fees           numeric(18,2);
  v_discrepancy    numeric(18,2);
  v_recon          public.interbank_reconciliation;
begin
  if not public.is_admin() then
    raise exception 'not_authorized' using errcode = 'P0001';
  end if;

  if v_rail not in ('ALL', 'RTGS', 'NPSB', 'BEFTN') then
    raise exception 'ib_invalid_rail' using errcode = 'P0001';
  end if;

  select coalesce(sum(case when status = 'successful' then transfer_amount else 0 end), 0),
         coalesce(sum(case when status in ('pending', 'processing') then transfer_amount else 0 end), 0),
         coalesce(sum(case when status in ('failed', 'returned', 'reversed') then transfer_amount else 0 end), 0),
         coalesce(sum(case when status in ('pending', 'processing', 'successful') then fee_amount + vat_amount else 0 end), 0)
    into v_settled, v_pending, v_returned, v_fees
  from public.interbank_transfers
  where (v_rail = 'ALL' or rail = v_rail);

  -- Verify double-entry accounting identity:
  -- 1) Global bridge == sum of all credit-normal ledger accounts
  -- 2) Rail-scoped debits == rail-scoped credits across interbank_ledger_entries
  select coalesce(balance, 0) into v_bridge_bal
  from public.interbank_ledger_accounts where code = 'IB-CUSTOMER-BRIDGE';

  select coalesce(sum(balance), 0) into v_credit_sum
  from public.interbank_ledger_accounts where normal_side = 'credit';

  if v_rail = 'ALL' then
    v_discrepancy := v_bridge_bal - v_credit_sum;
  else
    select coalesce(sum(case when e.entry_side = 'debit' then e.amount else -e.amount end), 0)
      into v_discrepancy
    from public.interbank_ledger_entries e
    join public.interbank_transfers t on t.id = e.transfer_id
    where t.rail = v_rail;
  end if;

  insert into public.interbank_reconciliation (
    rail, reconciliation_date, expected_total, settled_total, pending_total,
    returned_total, fee_total, discrepancy_amount, status, notes, checked_by
  ) values (
    v_rail, current_date, v_settled + v_pending + v_fees, v_settled, v_pending,
    v_returned, v_fees, v_discrepancy,
    case when v_discrepancy = 0.00 then 'balanced' else 'mismatch' end,
    format('Double-entry bridge=৳%s, credit_sum=৳%s', to_char(v_bridge_bal, 'FM999,999,990.00'), to_char(v_credit_sum, 'FM999,999,990.00')),
    auth.uid()
  )
  returning * into v_recon;

  return v_recon;
end;
$$;

grant execute on function public.ib_reconcile_ledger(text) to authenticated;
