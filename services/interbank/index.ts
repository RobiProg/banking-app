import { supabase } from '../../lib/supabase';
import type {
  InterbankBank,
  InterbankBatch,
  InterbankFeeQuote,
  InterbankLedgerAccount,
  InterbankLedgerEntry,
  InterbankProviderLog,
  InterbankRail,
  InterbankReconciliation,
  InterbankRecipientVerification,
  InterbankTransfer,
  InterbankTransferEvent,
  InterbankTransferStatus,
} from '../../types/interbank';
import { mapInterbankError } from './errors';
import {
  getInterbankAdapter,
  type AdapterMode,
  type AdapterResult,
  type InitiateInterbankInput,
} from './providerAdapter';

export * from './errors';
export * from './providerAdapter';
export * from './simulationEngine';

/** Generate an idempotency key for interbank transfer requests. */
export function generateInterbankIdempotencyKey(): string {
  return `ib-${Date.now()}-${Math.random().toString(36).slice(2, 10)}-${Math.random().toString(36).slice(2, 8)}`;
}

// ---------- Bank, Recipient & Quote Operations (via Adapter) ----------

export async function listInterbankBanks(
  rail?: InterbankRail,
  mode: AdapterMode = 'simulator',
): Promise<AdapterResult<InterbankBank[]>> {
  return getInterbankAdapter(mode).listBanks(rail);
}

export async function verifyInterbankRecipient(
  bankId: string,
  accountNumber: string,
  rail: InterbankRail,
  mode: AdapterMode = 'simulator',
): Promise<AdapterResult<InterbankRecipientVerification>> {
  return getInterbankAdapter(mode).verifyRecipient(bankId, accountNumber, rail);
}

export async function quoteInterbankFee(
  rail: InterbankRail,
  amount: number,
  mode: AdapterMode = 'simulator',
): Promise<AdapterResult<InterbankFeeQuote>> {
  return getInterbankAdapter(mode).quoteFee(rail, amount);
}

export async function initiateInterbankTransfer(
  input: InitiateInterbankInput,
  mode: AdapterMode = 'simulator',
): Promise<AdapterResult<InterbankTransfer>> {
  return getInterbankAdapter(mode).initiateTransfer(input);
}

// ---------- Interbank Security PIN RPCs (Screen #7) ----------

export async function checkHasInterbankPin(): Promise<AdapterResult<boolean>> {
  try {
    const { data, error } = await supabase.rpc('ib_has_pin');
    if (error) return { data: null, errorMessage: mapInterbankError(error.message) };
    return { data: Boolean(data), errorMessage: null };
  } catch (err) {
    // eslint-disable-next-line no-console
    console.warn('[interbank] checkHasInterbankPin threw:', err);
    return { data: null, errorMessage: 'Could not check Interbank PIN status.' };
  }
}

export async function setInterbankPin(pin: string): Promise<AdapterResult<boolean>> {
  try {
    const { data, error } = await supabase.rpc('ib_set_pin', { p_pin: pin.trim() });
    if (error) return { data: null, errorMessage: mapInterbankError(error.message) };
    return { data: Boolean(data), errorMessage: null };
  } catch (err) {
    // eslint-disable-next-line no-console
    console.warn('[interbank] setInterbankPin threw:', err);
    return { data: null, errorMessage: 'Could not save Interbank PIN.' };
  }
}

// ---------- Transfer History, Events & Status Tracking ----------

export type InterbankListFilters = {
  rail?: InterbankRail;
  status?: InterbankTransferStatus;
  search?: string;
  limit?: number;
};

export async function listMyInterbankTransfers(
  filters: InterbankListFilters = {},
): Promise<AdapterResult<InterbankTransfer[]>> {
  try {
    let q = supabase
      .from('interbank_transfers')
      .select('*, interbank_banks(id, bank_code, name, short_name, swift_code)')
      .order('created_at', { ascending: false })
      .limit(filters.limit ?? 100);

    if (filters.rail) q = q.eq('rail', filters.rail);
    if (filters.status) q = q.eq('status', filters.status);
    if (filters.search && filters.search.trim()) {
      const term = filters.search.trim();
      q = q.or(
        `reference.ilike.%${term}%,recipient_name.ilike.%${term}%,recipient_account_number.ilike.%${term}%`,
      );
    }

    const { data, error } = await q;
    if (error) return { data: null, errorMessage: mapInterbankError(error.message) };
    return { data: (data as InterbankTransfer[]) ?? [], errorMessage: null };
  } catch (err) {
    // eslint-disable-next-line no-console
    console.warn('[interbank] listMyInterbankTransfers threw:', err);
    return { data: null, errorMessage: 'Failed to load interbank transfer history.' };
  }
}

export async function getInterbankTransferDetails(transferId: string): Promise<{
  transfer: InterbankTransfer | null;
  events: InterbankTransferEvent[];
  providerLogs: InterbankProviderLog[];
  errorMessage: string | null;
}> {
  try {
    const [txRes, evRes, logRes] = await Promise.all([
      supabase
        .from('interbank_transfers')
        .select('*, interbank_banks(id, bank_code, name, short_name, swift_code)')
        .eq('id', transferId)
        .maybeSingle(),
      supabase
        .from('interbank_transfer_events')
        .select('*')
        .eq('transfer_id', transferId)
        .order('created_at', { ascending: true }),
      supabase
        .from('interbank_provider_logs')
        .select('*')
        .eq('transfer_id', transferId)
        .order('created_at', { ascending: false }),
    ]);

    if (txRes.error) {
      return {
        transfer: null,
        events: [],
        providerLogs: [],
        errorMessage: mapInterbankError(txRes.error.message),
      };
    }

    return {
      transfer: (txRes.data as InterbankTransfer) ?? null,
      events: (evRes.data as InterbankTransferEvent[]) ?? [],
      providerLogs: (logRes.data as InterbankProviderLog[]) ?? [],
      errorMessage: txRes.data ? null : 'Interbank transfer not found.',
    };
  } catch (err) {
    // eslint-disable-next-line no-console
    console.warn('[interbank] getInterbankTransferDetails threw:', err);
    return {
      transfer: null,
      events: [],
      providerLogs: [],
      errorMessage: 'Failed to load transfer details.',
    };
  }
}

// ---------- Admin Operations (Batches, Ledger & Reconciliation) ----------

export async function listInterbankBatches(limit = 30): Promise<AdapterResult<InterbankBatch[]>> {
  try {
    const { data, error } = await supabase
      .from('interbank_batches')
      .select('*')
      .order('created_at', { ascending: false })
      .limit(limit);

    if (error) return { data: null, errorMessage: mapInterbankError(error.message) };
    return { data: (data as InterbankBatch[]) ?? [], errorMessage: null };
  } catch (err) {
    // eslint-disable-next-line no-console
    console.warn('[interbank] listInterbankBatches threw:', err);
    return { data: null, errorMessage: 'Failed to load BEFTN batches.' };
  }
}

export async function listInterbankLedgerAccounts(): Promise<
  AdapterResult<InterbankLedgerAccount[]>
> {
  try {
    const { data, error } = await supabase
      .from('interbank_ledger_accounts')
      .select('*')
      .order('code', { ascending: true });

    if (error) return { data: null, errorMessage: mapInterbankError(error.message) };
    return { data: (data as InterbankLedgerAccount[]) ?? [], errorMessage: null };
  } catch (err) {
    // eslint-disable-next-line no-console
    console.warn('[interbank] listInterbankLedgerAccounts threw:', err);
    return { data: null, errorMessage: 'Failed to load interbank ledger accounts.' };
  }
}

export async function listInterbankLedgerEntries(
  limit = 60,
): Promise<AdapterResult<InterbankLedgerEntry[]>> {
  try {
    const { data, error } = await supabase
      .from('interbank_ledger_entries')
      .select('*, interbank_ledger_accounts(code, name)')
      .order('created_at', { ascending: false })
      .limit(limit);

    if (error) return { data: null, errorMessage: mapInterbankError(error.message) };
    return { data: (data as InterbankLedgerEntry[]) ?? [], errorMessage: null };
  } catch (err) {
    // eslint-disable-next-line no-console
    console.warn('[interbank] listInterbankLedgerEntries threw:', err);
    return { data: null, errorMessage: 'Failed to load interbank ledger entries.' };
  }
}

export async function listInterbankReconciliations(
  limit = 20,
): Promise<AdapterResult<InterbankReconciliation[]>> {
  try {
    const { data, error } = await supabase
      .from('interbank_reconciliation')
      .select('*')
      .order('created_at', { ascending: false })
      .limit(limit);

    if (error) return { data: null, errorMessage: mapInterbankError(error.message) };
    return { data: (data as InterbankReconciliation[]) ?? [], errorMessage: null };
  } catch (err) {
    // eslint-disable-next-line no-console
    console.warn('[interbank] listInterbankReconciliations threw:', err);
    return { data: null, errorMessage: 'Failed to load reconciliation reports.' };
  }
}
