import type { Clock } from '@heynixie/clock';
import type { CheckedTables } from '@heynixie/db/migration';
import type { Definitions, Log } from '@heynixie/log/records';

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
  readonly charged_micros: number | null;
  readonly rate: string | null;
  readonly merchant: string;

  // paid, unconfirmed or not_charged
  readonly status: string;

  // rule, approval or lift, with the rule or approval that allowed it
  readonly allowed_by_kind: string;
  readonly allowed_by_ref: string | null;
  readonly allowed_by_revision: number | null;

  // conversation or task, with the task's ID; both null for a record written before the origin was kept
  readonly origin_kind: string | null;
  readonly origin_task: string | null;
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
  readonly updated_sequence: number;
}

interface VaultGroupView {
  readonly group_id: string;
  readonly short_id: string;
  readonly name: string;
}

export type WalletTables = CheckedTables<
  Readonly<{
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
