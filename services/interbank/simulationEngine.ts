import { supabase } from '../../lib/supabase';
import type {
  InterbankBatch,
  InterbankReconciliation,
  InterbankRail,
  InterbankTransfer,
  SimulationOutcome,
} from '../../types/interbank';
import { mapInterbankError } from './errors';
import { getInterbankAdapter, type AdapterResult } from './providerAdapter';

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export type SimulationProgressCallback = (stageLabel: string, transfer?: InterbankTransfer) => void;

/**
 * Stage 3: Independent Simulation Engine for RTGS, NPSB, and BEFTN.
 *
 * Notice:
 * - RTGS: Individual gross settlement simulation (2-step: processing -> terminal).
 * - NPSB: Near-real-time interbank switch simulation.
 * - BEFTN: Queued into an open batch (`pending`), then cleared via batch processor.
 * - All transactions are explicitly simulated (`is_simulated = true`).
 */

/**
 * Workflow 1: RTGS individual gross settlement simulation.
 */
export async function runRtgsSimulation(
  transferId: string,
  options?: {
    forcedOutcome?: Exclude<SimulationOutcome, 'processing' | 'reversed'>;
    reason?: string;
    onProgress?: SimulationProgressCallback;
    skipDelays?: boolean;
  },
): Promise<AdapterResult<InterbankTransfer>> {
  const adapter = getInterbankAdapter('simulator');

  options?.onProgress?.('Validating RTGS gross settlement queue…');
  if (!options?.skipDelays) await delay(450);

  const step1 = await adapter.processTransfer(transferId, 'processing');
  if (step1.errorMessage || !step1.data) {
    return step1;
  }

  options?.onProgress?.('Settling individual gross instruction (Simulated RTGS)…', step1.data);
  if (!options?.skipDelays) await delay(700);

  return adapter.processTransfer(transferId, options?.forcedOutcome, options?.reason);
}

/**
 * Workflow 2: NPSB near-real-time interbank switch simulation.
 */
export async function runNpsbSimulation(
  transferId: string,
  options?: {
    forcedOutcome?: Exclude<SimulationOutcome, 'processing' | 'reversed'>;
    reason?: string;
    onProgress?: SimulationProgressCallback;
    skipDelays?: boolean;
  },
): Promise<AdapterResult<InterbankTransfer>> {
  const adapter = getInterbankAdapter('simulator');

  options?.onProgress?.('Routing via simulated NPSB switch…');
  if (!options?.skipDelays) await delay(300);

  const step1 = await adapter.processTransfer(transferId, 'processing');
  if (step1.errorMessage || !step1.data) {
    return step1;
  }

  options?.onProgress?.('Awaiting destination bank acknowledgment…', step1.data);
  if (!options?.skipDelays) await delay(450);

  return adapter.processTransfer(transferId, options?.forcedOutcome, options?.reason);
}

/**
 * Workflow 3a: BEFTN queued batch acknowledgment (leaves transfer in `pending` inside its batch).
 */
export async function queueBeftnTransfer(
  transferId: string,
  options?: {
    onProgress?: SimulationProgressCallback;
    skipDelays?: boolean;
  },
): Promise<AdapterResult<InterbankTransfer>> {
  const adapter = getInterbankAdapter('simulator');

  options?.onProgress?.('Enqueuing instruction into open BEFTN clearing batch…');
  if (!options?.skipDelays) await delay(400);

  return adapter.getTransferStatus(transferId);
}

export type BeftnBatchResult = {
  batch_id: string;
  batch_number: string;
  status: InterbankBatch['status'];
  settled_count: number;
  failed_or_returned_count: number;
  settled_amount: number;
  returned_amount: number;
  reconciliation_id: string;
};

/**
 * Workflow 3b: Execute queued BEFTN clearing batch simulation.
 */
export async function runBeftnBatchSimulation(
  batchId: string,
): Promise<AdapterResult<BeftnBatchResult>> {
  try {
    const { data, error } = await supabase.rpc('ib_process_beftn_batch', {
      p_batch_id: batchId,
    });
    if (error) return { data: null, errorMessage: mapInterbankError(error.message) };
    return { data: data as BeftnBatchResult, errorMessage: null };
  } catch (err) {
    // eslint-disable-next-line no-console
    console.warn('[simulationEngine] runBeftnBatchSimulation threw:', err);
    return { data: null, errorMessage: 'BEFTN batch processing failed.' };
  }
}

/**
 * Unified rail dispatcher used by the Processing Screen (#8).
 */
export async function executeSimulatedTransferWorkflow(
  transfer: InterbankTransfer,
  options?: {
    forcedOutcome?: Exclude<SimulationOutcome, 'processing' | 'reversed'>;
    reason?: string;
    onProgress?: SimulationProgressCallback;
    skipDelays?: boolean;
  },
): Promise<AdapterResult<InterbankTransfer>> {
  if (transfer.rail === 'RTGS') {
    return runRtgsSimulation(transfer.id, options);
  }
  if (transfer.rail === 'NPSB') {
    return runNpsbSimulation(transfer.id, options);
  }
  // BEFTN remains queued in its clearing batch unless explicitly settled via batch processing
  return queueBeftnTransfer(transfer.id, options);
}

/**
 * Admin post-settlement reversal simulation (`successful` -> `reversed` with atomic refund).
 */
export async function simulateTransferReversal(
  transferId: string,
  reason: string,
): Promise<AdapterResult<InterbankTransfer>> {
  const adapter = getInterbankAdapter('simulator');
  return adapter.processTransfer(transferId, 'reversed', reason);
}

/**
 * Admin double-entry accounting reconciliation check.
 */
export async function runInterbankReconciliation(
  rail: InterbankRail | 'ALL' = 'ALL',
): Promise<AdapterResult<InterbankReconciliation>> {
  try {
    const { data, error } = await supabase.rpc('ib_reconcile_ledger', {
      p_rail: rail,
    });
    if (error) return { data: null, errorMessage: mapInterbankError(error.message) };
    return { data: data as InterbankReconciliation, errorMessage: null };
  } catch (err) {
    // eslint-disable-next-line no-console
    console.warn('[simulationEngine] runInterbankReconciliation threw:', err);
    return { data: null, errorMessage: 'Reconciliation failed.' };
  }
}
