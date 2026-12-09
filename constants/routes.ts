/**
 * Centralised route paths.
 *
 * Routes are typed by Expo Router at compile time, but keeping them as
 * string constants here avoids sprinkling stringly-typed paths across
 * screens and makes renames a single-file change.
 */
export const ROUTES = {
  // Public / auth
  splash: '/',
  login: '/(auth)/login',
  register: '/(auth)/register',
  resetPassword: '/(auth)/reset-password',

  // Customer app
  customer: '/(customer)',
  home: '/(customer)',
  transactions: '/(customer)/transactions',
  notifications: '/(customer)/notifications',
  profile: '/(customer)/profile',
  account: '/(customer)/account',
  deposit: '/(customer)/deposit',
  withdraw: '/(customer)/withdraw',
  sendMoney: '/(customer)/send-money',
  statement: '/(customer)/statement',
  transactionDetails: '/(customer)/transaction-details', // [id] appended at runtime

  // Interbank Transfer Module (Additive)
  interbank: '/(customer)/interbank',
  interbankBank: '/(customer)/interbank/bank',
  interbankAccountEntry: '/(customer)/interbank/account-entry',
  interbankVerifyRecipient: '/(customer)/interbank/verify-recipient',
  interbankAmount: '/(customer)/interbank/amount',
  interbankReview: '/(customer)/interbank/review',
  interbankPin: '/(customer)/interbank/pin',
  interbankProcessing: '/(customer)/interbank/processing',
  interbankReceipt: '/(customer)/interbank/receipt',
  interbankHistory: '/(customer)/interbank/history',

  // Admin / Staff app
  admin: '/(admin)',
  adminDashboard: '/(admin)',
  adminUsers: '/(admin)/users',
  adminAccounts: '/(admin)/accounts',
  adminBranches: '/(admin)/branches',
  adminDeposit: '/(admin)/deposit',
  adminInterbank: '/(admin)/interbank',
  adminTransactions: '/(admin)/transactions',
  adminUserDetails: '/(admin)/user-details', // [id] appended at runtime
} as const;

export function transactionDetailsPath(id: string): string {
  return `/(customer)/transaction-details?id=${encodeURIComponent(id)}`;
}

export function adminUserDetailsPath(id: string): string {
  return `/(admin)/user-details?id=${encodeURIComponent(id)}`;
}

export function adminDepositPath(account?: string): string {
  return account ? `/(admin)/deposit?account=${encodeURIComponent(account)}` : '/(admin)/deposit';
}

export function interbankTransferDetailsPath(id: string): string {
  return `/(customer)/interbank/${encodeURIComponent(id)}`;
}