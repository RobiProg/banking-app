import React, { createContext, useContext, useState } from 'react';
import type {
  InterbankBank,
  InterbankFeeQuote,
  InterbankRail,
  InterbankRecipientVerification,
  InterbankTransfer,
  SimulationOutcome,
} from '../../../types/interbank';

export type InterbankDraft = {
  rail: InterbankRail | null;
  bank: InterbankBank | null;
  accountNumber: string;
  verification: InterbankRecipientVerification | null;
  amount: string;
  purpose: string;
  quote: InterbankFeeQuote | null;
  idempotencyKey: string | null;
  forcedOutcome: Exclude<SimulationOutcome, 'processing' | 'reversed'> | null;
  initiatedTransfer: InterbankTransfer | null;
  finalTransfer: InterbankTransfer | null;
};

const INITIAL_DRAFT: InterbankDraft = {
  rail: null,
  bank: null,
  accountNumber: '',
  verification: null,
  amount: '',
  purpose: '',
  quote: null,
  idempotencyKey: null,
  forcedOutcome: null,
  initiatedTransfer: null,
  finalTransfer: null,
};

type ContextValue = {
  draft: InterbankDraft;
  patchDraft: (partial: Partial<InterbankDraft>) => void;
  resetDraft: () => void;
};

const InterbankContext = createContext<ContextValue | null>(null);

export function InterbankDraftProvider({ children }: { children: React.ReactNode }) {
  const [draft, setDraft] = useState<InterbankDraft>(INITIAL_DRAFT);

  function patchDraft(partial: Partial<InterbankDraft>) {
    setDraft((prev) => ({ ...prev, ...partial }));
  }

  function resetDraft() {
    setDraft(INITIAL_DRAFT);
  }

  return (
    <InterbankContext.Provider value={{ draft, patchDraft, resetDraft }}>
      {children}
    </InterbankContext.Provider>
  );
}

export function useInterbankDraft(): ContextValue {
  const ctx = useContext(InterbankContext);
  if (!ctx) {
    throw new Error('useInterbankDraft must be used inside InterbankDraftProvider');
  }
  return ctx;
}
