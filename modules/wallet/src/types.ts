import type { Clock } from '@heynixie/clock';
import type { CheckedTables } from '@heynixie/db/migration';
import type { Definitions, Log } from '@heynixie/log/records';

interface WalletBudgetTable {
  readonly budget_id: string;
  readonly account: string;
  readonly limit_micros: number;
  readonly updated_sequence: number;
}

interface WalletPurchaseTable {
  // the short ID that the model reads
  readonly purchase: string;
  readonly action_id: string;
  readonly attempt: number;
  readonly record_sequence: number;
  readonly recorded_at: number;
  readonly amount_micros: number;
  readonly currency: string;
  readonly page_total_micros: number | null;
  readonly charged_micros: number;
  readonly rate: string | null;
  readonly merchant: string;
  readonly approval: string;
  readonly card: string;
  readonly repeats: string | null;
  readonly cancelled_at: number | null;
  readonly updated_sequence: number;
}

// The vault's entries, which the wallet reads and never writes
interface VaultEntryView {
  readonly entry_id: string;
  readonly account: string;
  readonly kind: string;
  readonly group_id: string;
  readonly is_locked: number;
  readonly state: string;
  readonly version: number;
  readonly fingerprint: string | null;
  readonly currency: string | null;
  readonly budget: string | null;
  readonly updated_sequence: number;
}

interface VaultGroupView {
  readonly group_id: string;
  readonly short_id: string;
  readonly name: string;
}

export type WalletTables = CheckedTables<
  Readonly<{
    wallet_budgets: WalletBudgetTable;
    wallet_purchases: WalletPurchaseTable;
    vault_entries: VaultEntryView;
    vault_groups: VaultGroupView;
  }>,
  'vault_entries' | 'vault_groups'
>;

export interface WalletContext {
  readonly log: Log;
  readonly clock: Clock;
  readonly definitions: () => Definitions;
}
