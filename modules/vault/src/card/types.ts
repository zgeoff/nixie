import type { WriteTransaction } from '@heynixie/log/records';
import type { VaultRowReader } from '../types';

// One change of a card's monthly budget, which the wallet records beside the vault's own record
export interface CardBudgetChange {
  readonly account: string;

  // the name of the card's budget in the ledger
  readonly budgetID: string;

  // the monthly limit in USD micros
  readonly limitMicros: number;
}

// What the wallet gives the vault so that a card entry can exist. The vault holds no card until the
// wallet binds these, and keeps each card entry it already holds either way.
export interface VaultCardHooks {
  // the monthly limit of a new card that sets none, in USD micros
  readonly defaultMonthlyBudgetMicros: number;

  // Reads each card's budget again, which the vault awaits once a card was added, changed or
  // forgotten, so a rule that names the budget sees it at once.
  readonly refreshBudgets: () => Promise<void>;

  // Writes the budget record in the transaction that adds a card or changes its limit, so both
  // commit together or not at all.
  readonly writeBudgetSet: (tx: WriteTransaction, change: CardBudgetChange) => Promise<void>;

  // the monthly limit of each card in USD micros, by its account
  readonly readMonthlyBudgets: (reader: VaultRowReader) => Promise<ReadonlyMap<string, number>>;
}

// The fields that a card entry adds when it is made
export interface CardEntryFields {
  readonly fingerprint: string;
  readonly frameOrigins: readonly string[];
  readonly currency: string | null;

  // null for the wallet's default limit
  readonly monthlyBudgetMicros: number | null;
  readonly hooks: VaultCardHooks;
}
