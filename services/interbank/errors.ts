import { mapAuthError } from '../auth';

/**
 * Translate interbank PostgreSQL RPC errors and network errors into safe,
 * user-friendly messages without exposing database internals.
 */
export function mapInterbankError(raw: string): string {
  const code = raw.toLowerCase();

  if (code.includes('ib_invalid_rail')) {
    return 'Please choose a valid interbank rail (RTGS, NPSB, or BEFTN).';
  }
  if (code.includes('ib_invalid_amount')) {
    return 'Enter a valid BDT amount with at most 2 decimal places.';
  }
  if (code.includes('ib_amount_below_min')) {
    return 'Amount is below the minimum limit for the selected transfer method.';
  }
  if (code.includes('ib_amount_above_max')) {
    return 'Amount exceeds the maximum limit for the selected transfer method.';
  }
  if (code.includes('ib_bank_not_found')) {
    return 'Selected destination bank is unavailable or inactive.';
  }
  if (code.includes('ib_rail_not_supported')) {
    return 'The destination bank does not support the selected transfer method.';
  }
  if (code.includes('ib_recipient_not_found')) {
    return 'No simulated external account matched that bank and account number.';
  }
  if (code.includes('ib_recipient_inactive')) {
    return 'This recipient account is frozen or closed and cannot receive funds.';
  }
  if (code.includes('ib_recipient_rail_ineligible')) {
    return 'The recipient account does not accept transfers on this rail.';
  }
  if (code.includes('ib_invalid_pin_format')) {
    return 'Interbank PIN must be 4 to 6 numeric digits.';
  }
  if (code.includes('ib_pin_not_set')) {
    return 'Please set up your Interbank PIN before confirming this transfer.';
  }
  if (code.includes('ib_pin_locked')) {
    return 'Too many incorrect PIN attempts. Please wait 5 minutes and try again.';
  }
  if (code.includes('ib_invalid_pin')) {
    return 'Incorrect Interbank PIN. Please try again.';
  }
  if (code.includes('ib_invalid_purpose')) {
    return 'Please provide a transfer purpose (2 to 120 characters).';
  }
  if (code.includes('ib_missing_idempotency_key')) {
    return 'Missing request idempotency key. Please try again.';
  }
  if (code.includes('ib_transfer_not_found')) {
    return 'Interbank transfer record not found.';
  }
  if (code.includes('ib_invalid_state_transition')) {
    return 'This transfer can no longer transition to the requested state.';
  }
  if (code.includes('ib_batch_not_found')) {
    return 'BEFTN clearing batch not found.';
  }
  if (code.includes('ib_batch_already_processed')) {
    return 'This BEFTN clearing batch has already been processed.';
  }
  if (code.includes('insufficient_balance')) {
    return 'Insufficient SmartBank account balance (including interbank fee and VAT).';
  }
  if (code.includes('account_inactive')) {
    return 'Your SmartBank account is inactive or blocked.';
  }
  if (code.includes('no_account')) {
    return 'No SmartBank account is linked to your profile.';
  }
  if (code.includes('not_authorized')) {
    return 'You are not authorized to perform this interbank action.';
  }
  if (code.includes('provider_disabled')) {
    return 'Authorized external provider is disabled in simulation mode.';
  }
  if (
    code.includes('pgrst202') ||
    code.includes('schema cache') ||
    code.includes('could not find the function') ||
    code.includes('interbank_banks')
  ) {
    return 'Interbank database migration (0008_interbank_module.sql) is not applied yet.';
  }
  if (
    code.includes('network') ||
    code.includes('fetch') ||
    code.includes('timeout') ||
    code.includes('failed to fetch') ||
    code.includes('aborted')
  ) {
    return 'Network error communicating with SmartBank server. Your idempotency key protects against duplicates.';
  }

  return mapAuthError(raw);
}
