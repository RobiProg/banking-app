import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import Module from 'node:module';
import { execSync } from 'node:child_process';
import ts from 'typescript';

const ROOT = process.cwd();

/**
 * Lightweight in-process TypeScript loader using the project's installed `typescript`
 * compiler so we execute our actual TS services, adapters, and simulation engine.
 */
function loadTsProjectModule(relPath, mocks = {}) {
  const absTarget = path.resolve(ROOT, relPath);
  const cache = new Map();

  function loadFile(filePath) {
    if (cache.has(filePath)) return cache.get(filePath).exports;

    const mod = { exports: {} };
    cache.set(filePath, mod);

    const source = fs.readFileSync(filePath, 'utf8');
    const transpiled = ts.transpileModule(source, {
      compilerOptions: {
        module: ts.ModuleKind.CommonJS,
        target: ts.ScriptTarget.ES2022,
        esModuleInterop: true,
        strict: true,
      },
      fileName: filePath,
    });

    const customRequire = (specifier) => {
      if (mocks[specifier]) return mocks[specifier];

      if (specifier.startsWith('.')) {
        const base = path.resolve(path.dirname(filePath), specifier);
        const candidates = [
          base,
          `${base}.ts`,
          `${base}.tsx`,
          path.join(base, 'index.ts'),
        ];
        for (const c of candidates) {
          if (fs.existsSync(c) && fs.statSync(c).isFile()) {
            const norm = path.relative(ROOT, c).replace(/\\/g, '/');
            if (mocks[norm]) return mocks[norm];
            return loadFile(c);
          }
        }
      }

      const nodeRequire = Module.createRequire(filePath);
      return nodeRequire(specifier);
    };

    const fn = new Function('exports', 'require', 'module', '__filename', '__dirname', transpiled.outputText);
    fn(mod.exports, customRequire, mod, filePath, path.dirname(filePath));
    return mod.exports;
  }

  return loadFile(absTarget);
}

/**
 * Faithful stateful in-memory PostgreSQL + RLS + Double-Entry Ledger simulator
 * matching `supabase/migrations/0008_interbank_module.sql` semantics.
 */
function createInMemorySupabaseBackend() {
  let currentUserId = 'user-a';
  const roles = {
    'user-a': 'customer',
    'user-b': 'customer',
    'admin-1': 'admin',
  };

  const accounts = new Map([
    ['acc-a', { id: 'acc-a', user_id: 'user-a', account_number: 'AC1000000001', balance: 500000.0, status: 'active' }],
    ['acc-b', { id: 'acc-b', user_id: 'user-b', account_number: 'AC1000000002', balance: 25000.0, status: 'active' }],
  ]);

  const banks = [
    { id: 'bank-shap', bank_code: 'SHAP', name: 'Shapla Horizon Bank (Simulated)', short_name: 'Shapla Horizon', routing_prefix: '810', swift_code: 'SHAPBDDH', supports_rtgs: true, supports_npsb: true, supports_beftn: true, is_active: true, is_simulated: true },
    { id: 'bank-sund', bank_code: 'SUND', name: 'Sundarban Apex Bank (Simulated)', short_name: 'Sundarban Apex', routing_prefix: '820', swift_code: 'SUNDBDDH', supports_rtgs: true, supports_npsb: true, supports_beftn: true, is_active: true, is_simulated: true },
    { id: 'bank-sang', bank_code: 'SANG', name: 'Sangu Valley Bank (Simulated)', short_name: 'Sangu Valley', routing_prefix: '850', swift_code: 'SANGBDDH', supports_rtgs: false, supports_npsb: true, supports_beftn: true, is_active: true, is_simulated: true },
  ];

  const extAccounts = [
    { id: 'ext-1', bank_id: 'bank-shap', account_number: 'SH1001002001', account_title: 'Tanvir Ahmed Chowdhury', branch_name: 'Motijheel', routing_number: '810271001', account_type: 'savings', status: 'active', simulated_balance: 125000, accepts_rtgs: true, accepts_npsb: true, accepts_beftn: true, simulation_behavior: 'normal' },
    { id: 'ext-frozen', bank_id: 'bank-shap', account_number: 'SH1001002999', account_title: 'Frozen Beneficiary', branch_name: 'Dhanmondi', routing_number: '810271003', account_type: 'savings', status: 'frozen', simulated_balance: 10000, accepts_rtgs: true, accepts_npsb: true, accepts_beftn: true, simulation_behavior: 'normal' },
    { id: 'ext-ret', bank_id: 'bank-sund', account_number: 'SU2001003888', account_title: 'Return Test Account', branch_name: 'Barishal', routing_number: '820062003', account_type: 'savings', status: 'active', simulated_balance: 5000, accepts_rtgs: true, accepts_npsb: true, accepts_beftn: true, simulation_behavior: 'always_return' },
    { id: 'ext-fail', bank_id: 'bank-sund', account_number: 'SU2001003777', account_title: 'Fail Test Account', branch_name: 'Uttara', routing_number: '820273002', account_type: 'savings', status: 'active', simulated_balance: 2000, accepts_rtgs: true, accepts_npsb: true, accepts_beftn: true, simulation_behavior: 'always_fail' },
  ];

  const pins = new Map();
  const batches = [];
  const transfers = [];
  const events = [];
  const providerLogs = [];
  const notifications = [];
  const reconciliations = [];

  const ledgerAccounts = new Map([
    ['IB-CUSTOMER-BRIDGE', { id: 'l-1', code: 'IB-CUSTOMER-BRIDGE', normal_side: 'debit', debit_total: 0, credit_total: 0, balance: 0 }],
    ['IB-PENDING-HOLD', { id: 'l-2', code: 'IB-PENDING-HOLD', normal_side: 'credit', debit_total: 0, credit_total: 0, balance: 0 }],
    ['IB-RTGS-CLEARING', { id: 'l-3', code: 'IB-RTGS-CLEARING', normal_side: 'credit', debit_total: 0, credit_total: 0, balance: 0 }],
    ['IB-NPSB-CLEARING', { id: 'l-4', code: 'IB-NPSB-CLEARING', normal_side: 'credit', debit_total: 0, credit_total: 0, balance: 0 }],
    ['IB-BEFTN-CLEARING', { id: 'l-5', code: 'IB-BEFTN-CLEARING', normal_side: 'credit', debit_total: 0, credit_total: 0, balance: 0 }],
    ['IB-NOSTRO-SETTLEMENT', { id: 'l-6', code: 'IB-NOSTRO-SETTLEMENT', normal_side: 'credit', debit_total: 0, credit_total: 0, balance: 0 }],
    ['IB-FEE-REVENUE', { id: 'l-7', code: 'IB-FEE-REVENUE', normal_side: 'credit', debit_total: 0, credit_total: 0, balance: 0 }],
    ['IB-VAT-PAYABLE', { id: 'l-8', code: 'IB-VAT-PAYABLE', normal_side: 'credit', debit_total: 0, credit_total: 0, balance: 0 }],
  ]);
  const ledgerEntries = [];

  const round2 = (n) => Math.round(n * 100) / 100;

  function postEntry(journalId, transferId, batchId, code, side, amount) {
    const amt = round2(amount);
    if (amt <= 0) return;
    const acc = ledgerAccounts.get(code);
    ledgerEntries.push({ journal_group_id: journalId, transfer_id: transferId, batch_id: batchId, code, entry_side: side, amount: amt });
    if (side === 'debit') acc.debit_total = round2(acc.debit_total + amt);
    else acc.credit_total = round2(acc.credit_total + amt);
    acc.balance = acc.normal_side === 'debit'
      ? round2(acc.debit_total - acc.credit_total)
      : round2(acc.credit_total - acc.debit_total);
  }

  function quoteFee(rail, amount) {
    if (!['RTGS', 'NPSB', 'BEFTN'].includes(rail)) throw new Error('ib_invalid_rail');
    if (typeof amount !== 'number' || amount <= 0 || round2(amount) !== amount) throw new Error('ib_invalid_amount');
    const cfg = {
      RTGS: { min: 100000, max: 10000000, fee: 100, vat: 15, eta: 'RTGS simulated' },
      NPSB: { min: 10, max: 100000, fee: 10, vat: 1.5, eta: 'NPSB simulated' },
      BEFTN: { min: 1, max: 500000, fee: 0, vat: 0, eta: 'BEFTN batch' },
    }[rail];
    if (amount < cfg.min) throw new Error('ib_amount_below_min');
    if (amount > cfg.max) throw new Error('ib_amount_above_max');
    return {
      rail,
      currency: 'BDT',
      transfer_amount: amount,
      fee_amount: cfg.fee,
      vat_amount: cfg.vat,
      total_debit_amount: round2(amount + cfg.fee + cfg.vat),
      min_amount: cfg.min,
      max_amount: cfg.max,
      settlement_eta: cfg.eta,
    };
  }

  function executeSimulation(transferId, outcome = null, reason = null) {
    const isAdmin = roles[currentUserId] === 'admin';
    const tx = transfers.find((t) => t.id === transferId);
    if (!tx) throw new Error('ib_transfer_not_found');
    if (!isAdmin && tx.sender_user_id !== currentUserId) throw new Error('not_authorized');

    const recip = extAccounts.find((a) => a.id === tx.interbank_account_id);
    const target = outcome || (recip?.simulation_behavior === 'always_fail' ? 'failed' : recip?.simulation_behavior === 'always_return' ? 'returned' : 'successful');
    const clearingCode = `IB-${tx.rail}-CLEARING`;
    const senderAcc = [...accounts.values()].find((a) => a.id === tx.sender_account_id);

    if (target === 'reversed') {
      if (!isAdmin) throw new Error('not_authorized');
      if (tx.status !== 'successful') throw new Error('ib_invalid_state_transition');
      senderAcc.balance = round2(senderAcc.balance + Number(tx.total_debit_amount));
      if (recip) recip.simulated_balance = round2(Math.max(0, recip.simulated_balance - Number(tx.transfer_amount)));
      tx.status = 'reversed';
      tx.failure_reason = reason || 'Reversed';
      const j = `j-rev-${tx.id}`;
      postEntry(j, tx.id, tx.batch_id, 'IB-NOSTRO-SETTLEMENT', 'debit', Number(tx.transfer_amount));
      postEntry(j, tx.id, tx.batch_id, 'IB-FEE-REVENUE', 'debit', Number(tx.fee_amount));
      postEntry(j, tx.id, tx.batch_id, 'IB-VAT-PAYABLE', 'debit', Number(tx.vat_amount));
      postEntry(j, tx.id, tx.batch_id, 'IB-CUSTOMER-BRIDGE', 'credit', Number(tx.total_debit_amount));
      events.push({ id: `ev-${events.length + 1}`, transfer_id: tx.id, previous_status: 'successful', new_status: 'reversed', message: tx.failure_reason, created_at: new Date().toISOString() });
      return { ...tx };
    }

    if (!['pending', 'processing'].includes(tx.status)) throw new Error('ib_invalid_state_transition');

    if (tx.status === 'pending') {
      const j1 = `j-proc-${tx.id}`;
      postEntry(j1, tx.id, tx.batch_id, 'IB-PENDING-HOLD', 'debit', Number(tx.transfer_amount));
      postEntry(j1, tx.id, tx.batch_id, clearingCode, 'credit', Number(tx.transfer_amount));
      tx.status = 'processing';
      events.push({ id: `ev-${events.length + 1}`, transfer_id: tx.id, previous_status: 'pending', new_status: 'processing', message: 'Processing', created_at: new Date().toISOString() });
      if (target === 'processing') return { ...tx };
    }

    const j2 = `j-term-${tx.id}`;
    if (target === 'successful') {
      if (recip) recip.simulated_balance = round2(recip.simulated_balance + Number(tx.transfer_amount));
      postEntry(j2, tx.id, tx.batch_id, clearingCode, 'debit', Number(tx.transfer_amount));
      postEntry(j2, tx.id, tx.batch_id, 'IB-NOSTRO-SETTLEMENT', 'credit', Number(tx.transfer_amount));
      tx.status = 'successful';
      tx.provider_reference = `SIM-${tx.rail}-OK`;
    } else {
      senderAcc.balance = round2(senderAcc.balance + Number(tx.total_debit_amount));
      postEntry(j2, tx.id, tx.batch_id, clearingCode, 'debit', Number(tx.transfer_amount));
      postEntry(j2, tx.id, tx.batch_id, 'IB-FEE-REVENUE', 'debit', Number(tx.fee_amount));
      postEntry(j2, tx.id, tx.batch_id, 'IB-VAT-PAYABLE', 'debit', Number(tx.vat_amount));
      postEntry(j2, tx.id, tx.batch_id, 'IB-CUSTOMER-BRIDGE', 'credit', Number(tx.total_debit_amount));
      tx.status = target;
      tx.failure_reason = reason || `Simulated ${target}`;
    }
    events.push({ id: `ev-${events.length + 1}`, transfer_id: tx.id, previous_status: 'processing', new_status: tx.status, message: tx.failure_reason || 'Settled', created_at: new Date().toISOString() });
    return { ...tx };
  }

  // Serialized async lock simulation matching PostgreSQL FOR UPDATE
  let txLock = Promise.resolve();
  async function withAccountLock(fn) {
    const prev = txLock;
    let release;
    txLock = new Promise((r) => (release = r));
    await prev;
    try {
      return await fn();
    } finally {
      release();
    }
  }

  const supabase = {
    async rpc(fnName, params = {}) {
      try {
        if (fnName === 'ib_list_banks') {
          const r = params.p_rail;
          const res = banks.filter((b) =>
            !r || (r === 'RTGS' && b.supports_rtgs) || (r === 'NPSB' && b.supports_npsb) || (r === 'BEFTN' && b.supports_beftn),
          );
          return { data: res, error: null };
        }
        if (fnName === 'ib_quote_fee') {
          return { data: quoteFee(params.p_rail, params.p_amount), error: null };
        }
        if (fnName === 'ib_verify_recipient') {
          const bank = banks.find((b) => b.id === params.p_bank_id && b.is_active);
          if (!bank) throw new Error('ib_bank_not_found');
          const r = params.p_rail;
          if ((r === 'RTGS' && !bank.supports_rtgs) || (r === 'NPSB' && !bank.supports_npsb) || (r === 'BEFTN' && !bank.supports_beftn)) {
            throw new Error('ib_rail_not_supported');
          }
          const acc = extAccounts.find((a) => a.bank_id === bank.id && a.account_number === params.p_account_number);
          if (!acc) throw new Error('ib_recipient_not_found');
          if (acc.status !== 'active') throw new Error('ib_recipient_inactive');
          return {
            data: {
              interbank_account_id: acc.id,
              bank_id: bank.id,
              bank_name: bank.name,
              bank_short_name: bank.short_name,
              bank_code: bank.bank_code,
              account_number: acc.account_number,
              masked_account_number: `••••${acc.account_number.slice(-4)}`,
              account_title: acc.account_title,
              branch_name: acc.branch_name,
              routing_number: acc.routing_number,
              account_type: acc.account_type,
              status: acc.status,
              simulation_behavior: acc.simulation_behavior,
              verified: true,
              is_simulated: true,
            },
            error: null,
          };
        }
        if (fnName === 'ib_has_pin') {
          return { data: pins.has(currentUserId), error: null };
        }
        if (fnName === 'ib_set_pin') {
          if (!/^\d{4,6}$/.test(params.p_pin)) throw new Error('ib_invalid_pin_format');
          pins.set(currentUserId, { hash: `bcrypt:${params.p_pin}`, fails: 0 });
          return { data: true, error: null };
        }
        if (fnName === 'ib_initiate_transfer') {
          return await withAccountLock(async () => {
            const dup = transfers.find((t) => t.sender_user_id === currentUserId && t.idempotency_key === params.p_idempotency_key);
            if (dup) return { data: { ...dup }, error: null };

            const pinRow = pins.get(currentUserId);
            if (!pinRow) throw new Error('ib_pin_not_set');
            if (pinRow.hash !== `bcrypt:${params.p_pin}`) throw new Error('ib_invalid_pin');

            const quote = quoteFee(params.p_rail, params.p_amount);
            const bank = banks.find((b) => b.id === params.p_bank_id && b.is_active);
            if (!bank) throw new Error('ib_bank_not_found');
            if (params.p_rail === 'RTGS' && !bank.supports_rtgs) throw new Error('ib_rail_not_supported');

            const recip = extAccounts.find((a) => a.bank_id === bank.id && a.account_number === params.p_recipient_account_number);
            if (!recip) throw new Error('ib_recipient_not_found');
            if (recip.status !== 'active') throw new Error('ib_recipient_inactive');

            const senderAcc = [...accounts.values()].find((a) => a.user_id === currentUserId);
            if (!senderAcc) throw new Error('no_account');
            if (senderAcc.status !== 'active') throw new Error('account_inactive');
            if (senderAcc.balance < quote.total_debit_amount) throw new Error('insufficient_balance');

            senderAcc.balance = round2(senderAcc.balance - quote.total_debit_amount);

            let batchId = null;
            if (params.p_rail === 'BEFTN') {
              let batch = batches.find((b) => b.status === 'open');
              if (!batch) {
                batch = { id: `batch-${batches.length + 1}`, batch_number: `BEFTN-${batches.length + 1}`, rail: 'BEFTN', status: 'open', total_count: 0, total_amount: '0.00', total_fees: '0.00', created_at: new Date().toISOString(), processed_at: null };
                batches.push(batch);
              }
              batch.total_count += 1;
              batch.total_amount = round2(Number(batch.total_amount) + quote.transfer_amount).toFixed(2);
              batch.total_fees = round2(Number(batch.total_fees) + quote.fee_amount + quote.vat_amount).toFixed(2);
              batchId = batch.id;
            }

            const tx = {
              id: `tx-${transfers.length + 1}`,
              reference: `IB-${params.p_rail}-${transfers.length + 1}`,
              sender_user_id: currentUserId,
              sender_account_id: senderAcc.id,
              destination_bank_id: bank.id,
              interbank_account_id: recip.id,
              recipient_account_number: recip.account_number,
              recipient_name: recip.account_title,
              routing_number: recip.routing_number,
              rail: params.p_rail,
              transfer_amount: quote.transfer_amount.toFixed(2),
              fee_amount: quote.fee_amount.toFixed(2),
              vat_amount: quote.vat_amount.toFixed(2),
              total_debit_amount: quote.total_debit_amount.toFixed(2),
              currency: 'BDT',
              purpose: params.p_purpose,
              status: 'pending',
              batch_id: batchId,
              provider_name: params.p_provider_name || 'SimulatorAdapter',
              provider_reference: null,
              idempotency_key: params.p_idempotency_key,
              failure_reason: null,
              is_simulated: true,
              created_at: new Date().toISOString(),
              completed_at: null,
              interbank_banks: bank,
            };
            transfers.push(tx);

            const jId = `j-init-${tx.id}`;
            postEntry(jId, tx.id, batchId, 'IB-CUSTOMER-BRIDGE', 'debit', quote.total_debit_amount);
            postEntry(jId, tx.id, batchId, 'IB-PENDING-HOLD', 'credit', quote.transfer_amount);
            postEntry(jId, tx.id, batchId, 'IB-FEE-REVENUE', 'credit', quote.fee_amount);
            postEntry(jId, tx.id, batchId, 'IB-VAT-PAYABLE', 'credit', quote.vat_amount);

            events.push({ id: `ev-${events.length + 1}`, transfer_id: tx.id, previous_status: null, new_status: 'pending', message: 'Initiated', created_at: new Date().toISOString() });
            providerLogs.push({ id: `log-${providerLogs.length + 1}`, transfer_id: tx.id, adapter_name: tx.provider_name, operation: 'initiateTransfer', status_code: '202_ACCEPTED' });
            notifications.push({ user_id: currentUserId, title: `Simulated ${params.p_rail} Transfer Initiated`, related_transaction_id: null });

            return { data: { ...tx }, error: null };
          });
        }
        if (fnName === 'ib_execute_simulation') {
          return await withAccountLock(async () => ({
            data: executeSimulation(params.p_transfer_id, params.p_outcome, params.p_reason),
            error: null,
          }));
        }
        if (fnName === 'ib_process_beftn_batch') {
          return await withAccountLock(async () => {
            const batch = batches.find((b) => b.id === params.p_batch_id);
            if (!batch) throw new Error('ib_batch_not_found');
            if (!['open', 'processing'].includes(batch.status)) throw new Error('ib_batch_already_processed');
            const batchTxs = transfers.filter((t) => t.batch_id === batch.id);
            if (roles[currentUserId] !== 'admin' && batchTxs.some((t) => t.sender_user_id !== currentUserId)) {
              throw new Error('not_authorized');
            }
            let settledCount = 0;
            let failCount = 0;
            let settledAmt = 0;
            let retAmt = 0;
            for (const t of batchTxs) {
              const updated = executeSimulation(t.id, null, null);
              if (updated.status === 'successful') {
                settledCount += 1;
                settledAmt = round2(settledAmt + Number(updated.transfer_amount));
              } else {
                failCount += 1;
                retAmt = round2(retAmt + Number(updated.transfer_amount));
              }
            }
            batch.status = failCount === 0 ? 'completed' : 'partially_failed';
            const recon = {
              id: `rec-${reconciliations.length + 1}`,
              batch_id: batch.id,
              rail: 'BEFTN',
              status: round2(Number(batch.total_amount) - (settledAmt + retAmt)) === 0 ? 'balanced' : 'mismatch',
              discrepancy_amount: round2(Number(batch.total_amount) - (settledAmt + retAmt)).toFixed(2),
            };
            reconciliations.push(recon);
            return {
              data: {
                batch_id: batch.id,
                batch_number: batch.batch_number,
                status: batch.status,
                settled_count: settledCount,
                failed_or_returned_count: failCount,
                settled_amount: settledAmt,
                returned_amount: retAmt,
                reconciliation_id: recon.id,
              },
              error: null,
            };
          });
        }
        if (fnName === 'ib_reconcile_ledger') {
          if (roles[currentUserId] !== 'admin') throw new Error('not_authorized');
          const bridge = ledgerAccounts.get('IB-CUSTOMER-BRIDGE').balance;
          const creditSum = round2([...ledgerAccounts.values()].filter((a) => a.normal_side === 'credit').reduce((s, a) => s + a.balance, 0));
          const disc = round2(bridge - creditSum);
          const recon = {
            id: `rec-${reconciliations.length + 1}`,
            rail: params.p_rail || 'ALL',
            status: disc === 0 ? 'balanced' : 'mismatch',
            discrepancy_amount: disc.toFixed(2),
            settled_total: ledgerAccounts.get('IB-NOSTRO-SETTLEMENT').balance.toFixed(2),
            pending_total: ledgerAccounts.get('IB-PENDING-HOLD').balance.toFixed(2),
            fee_total: round2(ledgerAccounts.get('IB-FEE-REVENUE').balance + ledgerAccounts.get('IB-VAT-PAYABLE').balance).toFixed(2),
          };
          reconciliations.push(recon);
          return { data: recon, error: null };
        }
        throw new Error(`Unknown RPC: ${fnName}`);
      } catch (err) {
        return { data: null, error: { message: err.message } };
      }
    },
    from(table) {
      let rows = [];
      if (table === 'interbank_transfers') {
        rows = transfers.filter((t) => roles[currentUserId] === 'admin' || t.sender_user_id === currentUserId);
      } else if (table === 'interbank_transfer_events') {
        rows = events.filter((e) => {
          if (roles[currentUserId] === 'admin') return true;
          const parent = transfers.find((t) => t.id === e.transfer_id);
          return parent && parent.sender_user_id === currentUserId;
        });
      } else if (table === 'interbank_provider_logs') {
        rows = providerLogs;
      } else if (table === 'interbank_ledger_accounts') {
        rows = roles[currentUserId] === 'admin' ? [...ledgerAccounts.values()] : [];
      }
      const query = {
        _filters: [],
        select() { return query; },
        eq(col, val) { query._filters.push((r) => r[col] === val); return query; },
        or() { return query; },
        order() { return query; },
        limit() { return query; },
        async maybeSingle() {
          const out = rows.filter((r) => query._filters.every((f) => f(r)));
          return { data: out[0] ?? null, error: null };
        },
        then(resolve) {
          const out = rows.filter((r) => query._filters.every((f) => f(r)));
          return Promise.resolve({ data: out, error: null }).then(resolve);
        },
      };
      return query;
    },
  };

  return {
    supabase,
    setUser: (uid) => { currentUserId = uid; },
    getAccount: (id) => accounts.get(id),
    getLedgerEntries: () => ledgerEntries,
    getLedgerAccounts: () => ledgerAccounts,
    getNotifications: () => notifications,
  };
}

const backend = createInMemorySupabaseBackend();
const mocks = {
  'lib/supabase.ts': { supabase: backend.supabase, default: backend.supabase },
  'services/auth.ts': {
    mapAuthError: (msg) => msg || 'Auth error',
  },
};

const interbankSvc = loadTsProjectModule('services/interbank/index.ts', mocks);

test('Stage 5: SimulatorAdapter enabled & AuthorizedProviderAdapter disabled', async () => {
  const sim = interbankSvc.getInterbankAdapter('simulator');
  const authAdapter = interbankSvc.getInterbankAdapter('authorized');

  assert.equal(sim.isEnabled, true);
  assert.equal(sim.isSimulated, true);
  assert.equal(authAdapter.isEnabled, false);
  assert.equal(authAdapter.isSimulated, false);

  const denied = await authAdapter.initiateTransfer({
    bankId: 'bank-shap',
    recipientAccountNumber: 'SH1001002001',
    rail: 'NPSB',
    amount: 100,
    purpose: 'Test',
    pin: '1234',
    idempotencyKey: 'k1',
  });
  assert.equal(denied.data, null);
  assert.match(denied.errorMessage, /disabled/i);
});

test('Stage 2 & 3: Bank listing, recipient verification, invalid/frozen recipient & rail checks', async () => {
  backend.setUser('user-a');

  const rtgsBanks = await interbankSvc.listInterbankBanks('RTGS');
  assert.equal(rtgsBanks.errorMessage, null);
  assert.equal(rtgsBanks.data.some((b) => b.bank_code === 'SANG'), false);

  const okVerify = await interbankSvc.verifyInterbankRecipient('bank-shap', 'SH1001002001', 'NPSB');
  assert.equal(okVerify.errorMessage, null);
  assert.equal(okVerify.data.verified, true);
  assert.equal(okVerify.data.is_simulated, true);

  const frozen = await interbankSvc.verifyInterbankRecipient('bank-shap', 'SH1001002999', 'NPSB');
  assert.equal(frozen.data, null);
  assert.match(frozen.errorMessage, /frozen or closed/i);

  const missing = await interbankSvc.verifyInterbankRecipient('bank-shap', 'UNKNOWN999', 'NPSB');
  assert.equal(missing.data, null);
  assert.match(missing.errorMessage, /no simulated external account/i);
});

test('Stage 2 & 3: First-time PIN setup, wrong PIN, insufficient balance & all 3 rails (NPSB, RTGS, BEFTN)', async () => {
  backend.setUser('user-a');

  const hasBefore = await interbankSvc.checkHasInterbankPin();
  assert.equal(hasBefore.data, false);

  const badPinFmt = await interbankSvc.setInterbankPin('12');
  assert.match(badPinFmt.errorMessage, /4 to 6/i);

  const setOk = await interbankSvc.setInterbankPin('4567');
  assert.equal(setOk.data, true);

  // Wrong PIN rejected
  const wrongPin = await interbankSvc.initiateInterbankTransfer({
    bankId: 'bank-shap',
    recipientAccountNumber: 'SH1001002001',
    rail: 'NPSB',
    amount: 500,
    purpose: 'Rent',
    pin: '0000',
    idempotencyKey: 'idem-wrong-pin',
  });
  assert.match(wrongPin.errorMessage, /incorrect interbank pin/i);

  // Insufficient balance rejected (balance = 500,000; RTGS 500,000 + 115 fee exceeds balance)
  const nsf = await interbankSvc.initiateInterbankTransfer({
    bankId: 'bank-shap',
    recipientAccountNumber: 'SH1001002001',
    rail: 'RTGS',
    amount: 500000,
    purpose: 'Too high',
    pin: '4567',
    idempotencyKey: 'idem-nsf',
  });
  assert.match(nsf.errorMessage, /insufficient/i);

  // 1) NPSB transfer + duplicate idempotency key + simulation settlement
  const npsb1 = await interbankSvc.initiateInterbankTransfer({
    bankId: 'bank-shap',
    recipientAccountNumber: 'SH1001002001',
    rail: 'NPSB',
    amount: 1000,
    purpose: 'NPSB payment',
    pin: '4567',
    idempotencyKey: 'idem-npsb-1',
  });
  assert.equal(npsb1.errorMessage, null);
  const npsbDup = await interbankSvc.initiateInterbankTransfer({
    bankId: 'bank-shap',
    recipientAccountNumber: 'SH1001002001',
    rail: 'NPSB',
    amount: 1000,
    purpose: 'NPSB payment',
    pin: '4567',
    idempotencyKey: 'idem-npsb-1',
  });
  assert.equal(npsbDup.data.id, npsb1.data.id);

  const npsbDone = await interbankSvc.runNpsbSimulation(npsb1.data.id, { skipDelays: true });
  assert.equal(npsbDone.data.status, 'successful');

  // 2) RTGS transfer + gross settlement simulation
  const rtgs1 = await interbankSvc.initiateInterbankTransfer({
    bankId: 'bank-shap',
    recipientAccountNumber: 'SH1001002001',
    rail: 'RTGS',
    amount: 100000,
    purpose: 'RTGS supplier',
    pin: '4567',
    idempotencyKey: 'idem-rtgs-1',
  });
  const rtgsDone = await interbankSvc.runRtgsSimulation(rtgs1.data.id, { skipDelays: true });
  assert.equal(rtgsDone.data.status, 'successful');

  // 3) BEFTN queued batch processing (1 normal + 1 auto-return)
  const beftn1 = await interbankSvc.initiateInterbankTransfer({
    bankId: 'bank-shap',
    recipientAccountNumber: 'SH1001002001',
    rail: 'BEFTN',
    amount: 2000,
    purpose: 'BEFTN salary',
    pin: '4567',
    idempotencyKey: 'idem-beftn-1',
  });
  assert.equal(beftn1.data.status, 'pending');

  const beftn2 = await interbankSvc.initiateInterbankTransfer({
    bankId: 'bank-sund',
    recipientAccountNumber: 'SU2001003888',
    rail: 'BEFTN',
    amount: 1500,
    purpose: 'BEFTN return test',
    pin: '4567',
    idempotencyKey: 'idem-beftn-2',
  });
  assert.equal(beftn2.data.batch_id, beftn1.data.batch_id);

  const batchRes = await interbankSvc.runBeftnBatchSimulation(beftn1.data.batch_id);
  assert.equal(batchRes.errorMessage, null);
  assert.equal(batchRes.data.settled_count, 1);
  assert.equal(batchRes.data.failed_or_returned_count, 1);
  assert.equal(batchRes.data.settled_amount, 2000);
  assert.equal(batchRes.data.returned_amount, 1500);
});

test('Stage 6: Failed transfer refund, Admin reversal, Concurrency race, RLS isolation & Accounting consistency', async () => {
  backend.setUser('user-a');
  const balBefore = backend.getAccount('acc-a').balance;

  // Failed outcome auto-refunds full debit
  const failTx = await interbankSvc.initiateInterbankTransfer({
    bankId: 'bank-sund',
    recipientAccountNumber: 'SU2001003777',
    rail: 'NPSB',
    amount: 500,
    purpose: 'Fail test',
    pin: '4567',
    idempotencyKey: 'idem-fail-1',
  });
  const failRes = await interbankSvc.runNpsbSimulation(failTx.data.id, { skipDelays: true });
  assert.equal(failRes.data.status, 'failed');
  assert.equal(backend.getAccount('acc-a').balance, balBefore);

  // Concurrency test on User B (balance = 25,000): two concurrent 20,000 BEFTN transfers
  backend.setUser('user-b');
  await interbankSvc.setInterbankPin('2222');
  const [c1, c2] = await Promise.all([
    interbankSvc.initiateInterbankTransfer({
      bankId: 'bank-shap',
      recipientAccountNumber: 'SH1001002001',
      rail: 'BEFTN',
      amount: 20000,
      purpose: 'Concurrent 1',
      pin: '2222',
      idempotencyKey: 'idem-conc-1',
    }),
    interbankSvc.initiateInterbankTransfer({
      bankId: 'bank-shap',
      recipientAccountNumber: 'SH1001002001',
      rail: 'BEFTN',
      amount: 20000,
      purpose: 'Concurrent 2',
      pin: '2222',
      idempotencyKey: 'idem-conc-2',
    }),
  ]);
  const successes = [c1, c2].filter((r) => r.data !== null);
  const failures = [c1, c2].filter((r) => r.errorMessage !== null);
  assert.equal(successes.length, 1);
  assert.equal(failures.length, 1);
  assert.equal(backend.getAccount('acc-b').balance, 5000);

  // RLS isolation: User B cannot read User A's transfers
  const userBList = await interbankSvc.listMyInterbankTransfers();
  assert.equal(userBList.data.every((t) => t.sender_user_id === 'user-b'), true);

  // Non-admin cannot reconcile ledger
  const nonAdminRecon = await interbankSvc.runInterbankReconciliation('ALL');
  assert.match(nonAdminRecon.errorMessage, /not authorized/i);

  // Admin can reverse a settled transfer and run balanced reconciliation
  backend.setUser('admin-1');
  const allTransfers = await interbankSvc.listMyInterbankTransfers();
  const settledNpsb = allTransfers.data.find((t) => t.rail === 'NPSB' && t.status === 'successful');
  assert.ok(settledNpsb);
  const balAForRev = backend.getAccount('acc-a').balance;
  const revRes = await interbankSvc.simulateTransferReversal(settledNpsb.id, 'Audit reversal test');
  assert.equal(revRes.data.status, 'reversed');
  assert.equal(backend.getAccount('acc-a').balance, balAForRev + Number(settledNpsb.total_debit_amount));

  // Double-entry ledger consistency: SUM(debits) === SUM(credits) and discrepancy === 0.00
  const entries = backend.getLedgerEntries();
  const debits = entries.filter((e) => e.entry_side === 'debit').reduce((s, e) => s + e.amount, 0);
  const credits = entries.filter((e) => e.entry_side === 'credit').reduce((s, e) => s + e.amount, 0);
  assert.equal(Math.round(debits * 100), Math.round(credits * 100));

  const recon = await interbankSvc.runInterbankReconciliation('ALL');
  assert.equal(recon.errorMessage, null);
  assert.equal(recon.data.status, 'balanced');
  assert.equal(recon.data.discrepancy_amount, '0.00');
});

test('Stage 6: Existing internal transfer logic & database files remain completely unmodified', () => {
  const diffOut = execSync('git diff main --name-only', { encoding: 'utf8' }).trim();
  const changed = diffOut ? diffOut.split(/\r?\n/) : [];
  const forbidden = [
    'app/(customer)/send-money.tsx',
    'services/transactions.ts',
    'services/accounts.ts',
    'services/auth.ts',
    'types/db.ts',
    'supabase/migrations/0001_schema.sql',
    'supabase/migrations/0002_rls.sql',
    'supabase/migrations/0003_functions.sql',
    'supabase/migrations/0007_srs_v2_alignment.sql',
  ];
  for (const f of forbidden) {
    assert.equal(changed.includes(f), false, `Protected file must not be modified: ${f}`);
  }
});
