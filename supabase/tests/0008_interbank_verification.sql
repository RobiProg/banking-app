-- ============================================================
-- SmartBank — Stage 6 Interbank Verification & Regression Suite
-- Run in Supabase SQL Editor AFTER applying 0008_interbank_module.sql
-- Wrapped in BEGIN ... ROLLBACK so test assertions leave no dirty data
-- (or run step-by-step with real test user UUIDs).
-- ============================================================

-- 1. Verify all 10 additive interbank tables exist with RLS enabled
select tablename, rowsecurity
from pg_tables
where schemaname = 'public'
  and tablename in (
    'interbank_banks',
    'interbank_accounts',
    'interbank_batches',
    'interbank_transfers',
    'interbank_transfer_events',
    'interbank_ledger_accounts',
    'interbank_ledger_entries',
    'interbank_provider_logs',
    'interbank_reconciliation',
    'interbank_security_pins'
  )
order by tablename;

-- 2. Verify all 8 fictional banks & 13 fictional accounts & 8 ledger accounts seeded
select count(*) as bank_count from public.interbank_banks where is_simulated = true;
select count(*) as account_count from public.interbank_accounts;
select count(*) as ledger_account_count from public.interbank_ledger_accounts;

-- 3. Verify existing internal transfer objects are untouched
select proname
from pg_proc
where pronamespace = 'public'::regnamespace
  and proname in ('app_transfer', 'lookup_recipient', 'app_withdraw', 'app_deposit', 'transfer_money')
order by proname;

-- 4. Automated PL/pgSQL Behavioral Verification Block (Rolls back cleanly at end)
do $$
declare
  v_user_a       uuid;
  v_user_b       uuid;
  v_admin_id     uuid;
  v_acc_a        public.accounts;
  v_bank_shap    uuid;
  v_bank_sund    uuid;
  v_bank_chit    uuid;
  v_quote        jsonb;
  v_verify       jsonb;
  v_tx_npsb      public.interbank_transfers;
  v_tx_npsb_dup  public.interbank_transfers;
  v_tx_rtgs      public.interbank_transfers;
  v_tx_beftn_1   public.interbank_transfers;
  v_tx_beftn_2   public.interbank_transfers;
  v_tx_fail      public.interbank_transfers;
  v_tx_ret       public.interbank_transfers;
  v_batch_res    jsonb;
  v_recon        public.interbank_reconciliation;
  v_bal_before   numeric(18,2);
  v_bal_after    numeric(18,2);
  v_debit_sum    numeric(18,2);
  v_credit_sum   numeric(18,2);
begin
  -- Pick 2 customer users & 1 admin user if available
  select id into v_user_a from public.profiles where role = 'customer' order by created_at asc limit 1;
  select id into v_user_b from public.profiles where role = 'customer' and id <> v_user_a order by created_at asc limit 1;
  select id into v_admin_id from public.profiles where role = 'admin' order by created_at asc limit 1;

  if v_user_a is null then
    raise notice 'SKIP: No customer profile found. Register a customer first to run behavioral SQL tests.';
    return;
  end if;

  -- Ensure test balance on User A
  update public.accounts set balance = 500000.00, status = 'active' where user_id = v_user_a returning * into v_acc_a;
  v_bal_before := v_acc_a.balance;

  select id into v_bank_shap from public.interbank_banks where bank_code = 'SHAP';
  select id into v_bank_sund from public.interbank_banks where bank_code = 'SUND';
  select id into v_bank_chit from public.interbank_banks where bank_code = 'CHIT';

  -- Impersonate User A via Supabase JWT claim GUC
  perform set_config('request.jwt.claim.sub', v_user_a::text, true);
  perform set_config('request.jwt.claim.role', 'authenticated', true);

  -- [T1] Quote fees for all 3 rails
  v_quote := public.ib_quote_fee('NPSB', 1000.00);
  assert (v_quote->>'total_debit_amount')::numeric = 1011.50, 'NPSB quote mismatch';
  v_quote := public.ib_quote_fee('RTGS', 100000.00);
  assert (v_quote->>'total_debit_amount')::numeric = 100115.00, 'RTGS quote mismatch';
  v_quote := public.ib_quote_fee('BEFTN', 5000.00);
  assert (v_quote->>'total_debit_amount')::numeric = 5000.00, 'BEFTN quote mismatch';

  -- [T2] Recipient verification & invalid/frozen recipient handling
  v_verify := public.ib_verify_recipient(v_bank_shap, 'SH1001002001', 'NPSB');
  assert (v_verify->>'verified')::boolean = true, 'Expected verified recipient';

  begin
    perform public.ib_verify_recipient(v_bank_shap, 'SH1001002999', 'NPSB');
    raise exception 'Expected ib_recipient_inactive for frozen account';
  exception when sqlstate 'P0001' then
    assert sqlerrm like '%ib_recipient_inactive%', 'Unexpected error for frozen account: ' || sqlerrm;
  end;

  begin
    perform public.ib_verify_recipient(v_bank_shap, 'DOESNOTEXIST', 'NPSB');
    raise exception 'Expected ib_recipient_not_found';
  exception when sqlstate 'P0001' then
    assert sqlerrm like '%ib_recipient_not_found%', 'Unexpected error for missing account: ' || sqlerrm;
  end;

  -- [T3] First-time PIN setup & wrong PIN rejection
  perform public.ib_set_pin('1234');
  assert public.ib_has_pin() = true, 'PIN should be marked set';

  begin
    perform public.ib_initiate_transfer(v_bank_shap, 'SH1001002001', 'NPSB', 1000.00, 'Test wrong PIN', '9999', 'idem-bad-pin');
    raise exception 'Expected ib_invalid_pin';
  exception when sqlstate 'P0001' then
    assert sqlerrm like '%ib_invalid_pin%', 'Unexpected error for wrong PIN: ' || sqlerrm;
  end;

  -- [T4] Insufficient balance rejection
  begin
    perform public.ib_initiate_transfer(v_bank_shap, 'SH1001002001', 'RTGS', 900000.00, 'Test NSF', '1234', 'idem-nsf');
    raise exception 'Expected insufficient_balance';
  exception when sqlstate 'P0001' then
    assert sqlerrm like '%insufficient_balance%', 'Unexpected error for NSF: ' || sqlerrm;
  end;

  -- [T5] NPSB initiate + idempotency duplicate + settle
  v_tx_npsb     := public.ib_initiate_transfer(v_bank_shap, 'SH1001002001', 'NPSB', 1000.00, 'NPSB test', '1234', 'idem-npsb-1');
  v_tx_npsb_dup := public.ib_initiate_transfer(v_bank_shap, 'SH1001002001', 'NPSB', 1000.00, 'NPSB test', '1234', 'idem-npsb-1');
  assert v_tx_npsb.id = v_tx_npsb_dup.id, 'Idempotency must return original transfer';
  v_tx_npsb := public.ib_execute_simulation(v_tx_npsb.id, null, null);
  assert v_tx_npsb.status = 'successful', 'NPSB simulation should succeed';

  -- [T6] RTGS initiate + gross settlement
  v_tx_rtgs := public.ib_initiate_transfer(v_bank_shap, 'SH1001002002', 'RTGS', 100000.00, 'RTGS test', '1234', 'idem-rtgs-1');
  v_tx_rtgs := public.ib_execute_simulation(v_tx_rtgs.id, null, null);
  assert v_tx_rtgs.status = 'successful', 'RTGS simulation should succeed';

  -- [T7] Failed & Returned simulations auto-refund full debit
  v_tx_fail := public.ib_initiate_transfer(v_bank_chit, 'CH3001004777', 'NPSB', 500.00, 'Fail sim', '1234', 'idem-fail-1');
  v_tx_fail := public.ib_execute_simulation(v_tx_fail.id, null, null);
  assert v_tx_fail.status = 'failed', 'Expected failed outcome';

  v_tx_ret := public.ib_initiate_transfer(v_bank_sund, 'SU2001003888', 'NPSB', 500.00, 'Return sim', '1234', 'idem-ret-1');
  v_tx_ret := public.ib_execute_simulation(v_tx_ret.id, null, null);
  assert v_tx_ret.status = 'returned', 'Expected returned outcome';

  -- [T8] BEFTN batch queuing + batch processing (1 normal + 1 return)
  v_tx_beftn_1 := public.ib_initiate_transfer(v_bank_shap, 'SH1001002001', 'BEFTN', 2000.00, 'BEFTN 1', '1234', 'idem-beftn-1');
  v_tx_beftn_2 := public.ib_initiate_transfer(v_bank_sund, 'SU2001003888', 'BEFTN', 1500.00, 'BEFTN 2', '1234', 'idem-beftn-2');
  assert v_tx_beftn_1.batch_id = v_tx_beftn_2.batch_id, 'BEFTN transfers should share open batch';
  v_batch_res := public.ib_process_beftn_batch(v_tx_beftn_1.batch_id);
  assert (v_batch_res->>'settled_count')::int = 1, 'Expected 1 BEFTN settled';
  assert (v_batch_res->>'failed_or_returned_count')::int = 1, 'Expected 1 BEFTN returned';

  -- [T9] Verify exact balance after successful debits and auto-refunds
  -- Net debits: NPSB (1011.50) + RTGS (100115.00) + BEFTN_1 (2000.00) = 103126.50
  select balance into v_bal_after from public.accounts where user_id = v_user_a;
  assert v_bal_after = v_bal_before - 103126.50,
    format('Balance mismatch: expected %s got %s', v_bal_before - 103126.50, v_bal_after);

  -- [T10] Double-entry accounting balance consistency
  select coalesce(sum(case when entry_side = 'debit' then amount else 0 end), 0),
         coalesce(sum(case when entry_side = 'credit' then amount else 0 end), 0)
    into v_debit_sum, v_credit_sum
  from public.interbank_ledger_entries;
  assert v_debit_sum = v_credit_sum, 'Double-entry debits must equal credits';

  -- [T11] Admin reversal & reconciliation
  if v_admin_id is not null then
    perform set_config('request.jwt.claim.sub', v_admin_id::text, true);
    v_tx_npsb := public.ib_execute_simulation(v_tx_npsb.id, 'reversed', 'Verification reversal');
    assert v_tx_npsb.status = 'reversed', 'Admin reversal should mark reversed';
    v_recon := public.ib_reconcile_ledger('ALL');
    assert v_recon.status = 'balanced' and v_recon.discrepancy_amount = 0.00, 'Reconciliation must be balanced';
  end if;

  -- [T12] RLS ownership isolation check (User B as 'authenticated' role cannot see User A transfers)
  if v_user_b is not null then
    set local role authenticated;
    perform set_config('request.jwt.claim.sub', v_user_b::text, true);
    perform set_config('request.jwt.claims', json_build_object('sub', v_user_b::text, 'role', 'authenticated')::text, true);
    assert (select count(*) from public.interbank_transfers where sender_user_id = v_user_a) = 0,
      'RLS isolation check failed: User B should not see User A transfers';
    reset role;
  end if;

  raise notice 'ALL STAGE 6 SQL VERIFICATION ASSERTIONS PASSED!';
  -- Rollback test block so demo DB remains clean
  raise exception 'ROLLBACK_TEST_OK';
exception when others then
  if sqlerrm = 'ROLLBACK_TEST_OK' then
    raise notice 'Verification completed cleanly and rolled back test mutations.';
  else
    raise;
  end if;
end $$;
