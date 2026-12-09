import { supabase } from '../../lib/supabase';
import type {
  InterbankBank,
  InterbankFeeQuote,
  InterbankRail,
  InterbankRecipientVerification,
  InterbankTransfer,
  SimulationOutcome,
} from '../../types/interbank';
import { mapInterbankError } from './errors';

export type InitiateInterbankInput = {
  bankId: string;
  recipientAccountNumber: string;
  rail: InterbankRail;
  amount: number;
  purpose: string;
  pin: string;
  idempotencyKey: string;
};

export type AdapterResult<T> = {
  data: T | null;
  errorMessage: string | null;
};

/**
 * Provider-independent Interbank Adapter contract (Stage 5).
 * Both the local SimulatorAdapter and a future AuthorizedProviderAdapter
 * conform to this interface so UI and orchestration never depend on a specific rail gateway.
 */
export interface InterbankProviderAdapter {
  readonly adapterName: string;
  readonly isSimulated: boolean;
  readonly isEnabled: boolean;

  listBanks(rail?: InterbankRail): Promise<AdapterResult<InterbankBank[]>>;

  verifyRecipient(
    bankId: string,
    accountNumber: string,
    rail: InterbankRail,
  ): Promise<AdapterResult<InterbankRecipientVerification>>;

  quoteFee(rail: InterbankRail, amount: number): Promise<AdapterResult<InterbankFeeQuote>>;

  initiateTransfer(input: InitiateInterbankInput): Promise<AdapterResult<InterbankTransfer>>;

  processTransfer(
    transferId: string,
    outcome?: SimulationOutcome,
    reason?: string,
  ): Promise<AdapterResult<InterbankTransfer>>;

  getTransferStatus(transferId: string): Promise<AdapterResult<InterbankTransfer>>;
}

/**
 * Active educational simulator adapter backed by Supabase PostgreSQL RPCs.
 */
export class SimulatorAdapter implements InterbankProviderAdapter {
  readonly adapterName = 'SimulatorAdapter';
  readonly isSimulated = true;
  readonly isEnabled = true;

  async listBanks(rail?: InterbankRail): Promise<AdapterResult<InterbankBank[]>> {
    try {
      const { data, error } = await supabase.rpc('ib_list_banks', {
        p_rail: rail ?? null,
      });
      if (error) return { data: null, errorMessage: mapInterbankError(error.message) };
      return { data: (data as InterbankBank[]) ?? [], errorMessage: null };
    } catch (err) {
      // eslint-disable-next-line no-console
      console.warn('[SimulatorAdapter] listBanks threw:', err);
      return { data: null, errorMessage: 'Failed to load simulated banks.' };
    }
  }

  async verifyRecipient(
    bankId: string,
    accountNumber: string,
    rail: InterbankRail,
  ): Promise<AdapterResult<InterbankRecipientVerification>> {
    try {
      const cleanAcc = accountNumber.replace(/\s+/g, '').trim().toUpperCase();
      const { data, error } = await supabase.rpc('ib_verify_recipient', {
        p_bank_id: bankId,
        p_account_number: cleanAcc,
        p_rail: rail,
      });
      if (error) return { data: null, errorMessage: mapInterbankError(error.message) };
      return { data: data as InterbankRecipientVerification, errorMessage: null };
    } catch (err) {
      // eslint-disable-next-line no-console
      console.warn('[SimulatorAdapter] verifyRecipient threw:', err);
      return { data: null, errorMessage: 'Recipient verification failed.' };
    }
  }

  async quoteFee(rail: InterbankRail, amount: number): Promise<AdapterResult<InterbankFeeQuote>> {
    try {
      const { data, error } = await supabase.rpc('ib_quote_fee', {
        p_rail: rail,
        p_amount: amount,
      });
      if (error) return { data: null, errorMessage: mapInterbankError(error.message) };
      return { data: data as InterbankFeeQuote, errorMessage: null };
    } catch (err) {
      // eslint-disable-next-line no-console
      console.warn('[SimulatorAdapter] quoteFee threw:', err);
      return { data: null, errorMessage: 'Could not calculate interbank fee quote.' };
    }
  }

  async initiateTransfer(input: InitiateInterbankInput): Promise<AdapterResult<InterbankTransfer>> {
    try {
      const cleanAcc = input.recipientAccountNumber.replace(/\s+/g, '').trim().toUpperCase();
      const { data, error } = await supabase.rpc('ib_initiate_transfer', {
        p_bank_id: input.bankId,
        p_recipient_account_number: cleanAcc,
        p_rail: input.rail,
        p_amount: input.amount,
        p_purpose: input.purpose.trim(),
        p_pin: input.pin.trim(),
        p_idempotency_key: input.idempotencyKey,
        p_provider_name: this.adapterName,
      });
      if (error) return { data: null, errorMessage: mapInterbankError(error.message) };
      return { data: data as InterbankTransfer, errorMessage: null };
    } catch (err) {
      // eslint-disable-next-line no-console
      console.warn('[SimulatorAdapter] initiateTransfer threw:', err);
      return { data: null, errorMessage: 'Transfer initiation failed. Please check history before retrying.' };
    }
  }

  async processTransfer(
    transferId: string,
    outcome?: SimulationOutcome,
    reason?: string,
  ): Promise<AdapterResult<InterbankTransfer>> {
    try {
      const { data, error } = await supabase.rpc('ib_execute_simulation', {
        p_transfer_id: transferId,
        p_outcome: outcome ?? null,
        p_reason: reason ?? null,
      });
      if (error) return { data: null, errorMessage: mapInterbankError(error.message) };
      return { data: data as InterbankTransfer, errorMessage: null };
    } catch (err) {
      // eslint-disable-next-line no-console
      console.warn('[SimulatorAdapter] processTransfer threw:', err);
      return { data: null, errorMessage: 'Simulation processing failed.' };
    }
  }

  async getTransferStatus(transferId: string): Promise<AdapterResult<InterbankTransfer>> {
    try {
      const { data, error } = await supabase
        .from('interbank_transfers')
        .select('*, interbank_banks(id, bank_code, name, short_name, swift_code)')
        .eq('id', transferId)
        .maybeSingle();

      if (error) return { data: null, errorMessage: mapInterbankError(error.message) };
      if (!data) return { data: null, errorMessage: 'Interbank transfer not found.' };
      return { data: data as InterbankTransfer, errorMessage: null };
    } catch (err) {
      // eslint-disable-next-line no-console
      console.warn('[SimulatorAdapter] getTransferStatus threw:', err);
      return { data: null, errorMessage: 'Could not retrieve transfer status.' };
    }
  }
}

/**
 * Disabled placeholder adapter for future integration with a licensed external
 * banking gateway (Bangladesh Bank NPSB/RTGS/BEFTN). Contains no real endpoints
 * or credentials and rejects all calls with PROVIDER_DISABLED.
 */
export class AuthorizedProviderAdapter implements InterbankProviderAdapter {
  readonly adapterName = 'AuthorizedProviderAdapter';
  readonly isSimulated = false;
  readonly isEnabled = false;

  private disabledResult<T>(): AdapterResult<T> {
    return {
      data: null,
      errorMessage: mapInterbankError('provider_disabled'),
    };
  }

  async listBanks(): Promise<AdapterResult<InterbankBank[]>> {
    return this.disabledResult();
  }

  async verifyRecipient(): Promise<AdapterResult<InterbankRecipientVerification>> {
    return this.disabledResult();
  }

  async quoteFee(): Promise<AdapterResult<InterbankFeeQuote>> {
    return this.disabledResult();
  }

  async initiateTransfer(): Promise<AdapterResult<InterbankTransfer>> {
    return this.disabledResult();
  }

  async processTransfer(): Promise<AdapterResult<InterbankTransfer>> {
    return this.disabledResult();
  }

  async getTransferStatus(): Promise<AdapterResult<InterbankTransfer>> {
    return this.disabledResult();
  }
}

export type AdapterMode = 'simulator' | 'authorized';

const simulatorInstance = new SimulatorAdapter();
const authorizedInstance = new AuthorizedProviderAdapter();

/**
 * Adapter factory. Always defaults to SimulatorAdapter while AuthorizedProviderAdapter
 * remains disabled in this simulation build.
 */
export function getInterbankAdapter(mode: AdapterMode = 'simulator'): InterbankProviderAdapter {
  if (mode === 'authorized') {
    return authorizedInstance;
  }
  return simulatorInstance;
}
