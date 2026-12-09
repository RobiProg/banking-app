/**
 * Additive TypeScript domain types for the independent Interbank Transfer Module.
 * Mirrors `supabase/migrations/0008_interbank_module.sql`.
 */

export type InterbankRail = 'RTGS' | 'NPSB' | 'BEFTN';

export type InterbankTransferStatus =
  | 'pending'
  | 'processing'
  | 'successful'
  | 'failed'
  | 'returned'
  | 'reversed';

export type SimulationOutcome =
  | 'processing'
  | 'successful'
  | 'failed'
  | 'returned'
  | 'reversed';

export type InterbankBank = {
  id: string;
  bank_code: string;
  name: string;
  short_name: string;
  routing_prefix: string;
  swift_code: string | null;
  supports_rtgs: boolean;
  supports_npsb: boolean;
  supports_beftn: boolean;
  is_active: boolean;
  is_simulated: boolean;
  created_at: string;
};

export type InterbankRecipientVerification = {
  interbank_account_id: string;
  bank_id: string;
  bank_name: string;
  bank_short_name: string;
  bank_code: string;
  account_number: string;
  masked_account_number: string;
  account_title: string;
  branch_name: string;
  routing_number: string;
  account_type: 'savings' | 'current' | 'corporate';
  status: 'active' | 'frozen' | 'closed';
  simulation_behavior: 'normal' | 'always_fail' | 'always_return';
  verified: boolean;
  is_simulated: boolean;
};

export type InterbankFeeQuote = {
  rail: InterbankRail;
  currency: 'BDT';
  transfer_amount: number;
  fee_amount: number;
  vat_amount: number;
  total_debit_amount: number;
  min_amount: number;
  max_amount: number;
  settlement_eta: string;
};

export type InterbankTransfer = {
  id: string;
  reference: string;
  sender_user_id: string;
  sender_account_id: string;
  destination_bank_id: string;
  interbank_account_id: string | null;
  recipient_account_number: string;
  recipient_name: string;
  routing_number: string;
  rail: InterbankRail;
  transfer_amount: string;
  fee_amount: string;
  vat_amount: string;
  total_debit_amount: string;
  currency: 'BDT';
  purpose: string;
  status: InterbankTransferStatus;
  batch_id: string | null;
  provider_name: string;
  provider_reference: string | null;
  idempotency_key: string;
  failure_reason: string | null;
  is_simulated: boolean;
  created_at: string;
  completed_at: string | null;
  interbank_banks?: Pick<InterbankBank, 'id' | 'bank_code' | 'name' | 'short_name' | 'swift_code'> | null;
};

export type InterbankTransferEvent = {
  id: string;
  transfer_id: string;
  previous_status: string | null;
  new_status: string;
  event_type: string;
  actor_user_id: string | null;
  message: string;
  metadata: Record<string, unknown>;
  created_at: string;
};

export type InterbankBatch = {
  id: string;
  batch_number: string;
  rail: 'BEFTN';
  status: 'open' | 'processing' | 'completed' | 'partially_failed';
  total_count: number;
  total_amount: string;
  total_fees: string;
  processed_by: string | null;
  created_at: string;
  processed_at: string | null;
};

export type InterbankLedgerAccount = {
  id: string;
  code: string;
  name: string;
  account_category: 'asset' | 'liability' | 'revenue' | 'clearing';
  normal_side: 'debit' | 'credit';
  currency: 'BDT';
  debit_total: string;
  credit_total: string;
  balance: string;
  created_at: string;
};

export type InterbankLedgerEntry = {
  id: string;
  journal_group_id: string;
  transfer_id: string | null;
  batch_id: string | null;
  ledger_account_id: string;
  entry_side: 'debit' | 'credit';
  amount: string;
  description: string;
  created_at: string;
  interbank_ledger_accounts?: Pick<InterbankLedgerAccount, 'code' | 'name'> | null;
};

export type InterbankProviderLog = {
  id: string;
  transfer_id: string | null;
  adapter_name: string;
  operation: string;
  request_payload: Record<string, unknown>;
  response_payload: Record<string, unknown>;
  status_code: string;
  latency_ms: number;
  created_at: string;
};

export type InterbankReconciliation = {
  id: string;
  batch_id: string | null;
  rail: InterbankRail | 'ALL';
  reconciliation_date: string;
  expected_total: string;
  settled_total: string;
  pending_total: string;
  returned_total: string;
  fee_total: string;
  discrepancy_amount: string;
  status: 'balanced' | 'mismatch' | 'resolved';
  notes: string | null;
  checked_by: string | null;
  created_at: string;
};

export type InterbankRailMetadata = {
  rail: InterbankRail;
  title: string;
  fullName: string;
  badge: string;
  minAmount: number;
  maxAmount: number;
  fee: number;
  vat: number;
  totalCharge: number;
  eta: string;
  description: string;
};

export const INTERBANK_RAIL_SPECS: Record<InterbankRail, InterbankRailMetadata> = {
  NPSB: {
    rail: 'NPSB',
    title: 'NPSB',
    fullName: 'National Payment Switch Bangladesh',
    badge: 'Near Real-Time',
    minAmount: 10,
    maxAmount: 100000,
    fee: 10,
    vat: 1.5,
    totalCharge: 11.5,
    eta: 'Simulated instant clearing (few seconds)',
    description: 'Retail account-to-account instant switch simulation up to ৳100,000.',
  },
  RTGS: {
    rail: 'RTGS',
    title: 'RTGS',
    fullName: 'Real-Time Gross Settlement',
    badge: 'High Value',
    minAmount: 100000,
    maxAmount: 10000000,
    fee: 100,
    vat: 15,
    totalCharge: 115,
    eta: 'Simulated individual gross settlement',
    description: 'High-value gross settlement simulation starting from ৳100,000.',
  },
  BEFTN: {
    rail: 'BEFTN',
    title: 'BEFTN',
    fullName: 'Bangladesh Electronic Funds Transfer Network',
    badge: 'Zero Fee Batch',
    minAmount: 1,
    maxAmount: 500000,
    fee: 0,
    vat: 0,
    totalCharge: 0,
    eta: 'Queued for simulated BEFTN clearing batch',
    description: 'Fee-free batch clearing simulation up to ৳500,000.',
  },
};
