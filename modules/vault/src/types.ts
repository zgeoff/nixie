import type { Clock } from '@heynixie/clock';
import type { CheckedTables } from '@heynixie/db/migration';
import type { Definitions, Log, WriteTransaction } from '@heynixie/log/records';
import type { VaultConfig } from './config/vault-config-schema';

interface VaultEntryTable {
  readonly entry_id: string;
  readonly account: string;
  readonly kind: string;
  readonly group_id: string;
  readonly is_locked: number;
  readonly is_assistant_owned: number;

  // a JSON array of origins
  readonly origins: string;
  readonly place_id: string | null;
  readonly username: string | null;
  readonly label_key_id: string;
  readonly secret_key_id: string;
  readonly version: number;
  readonly state: string;

  // advances when a forget begins, so a binding made before it never matches again
  readonly removal_counter: number;
  readonly updated_sequence: number;
}

interface VaultGroupTable {
  readonly group_id: string;
  readonly name: string;
  readonly is_default: number;
  readonly updated_sequence: number;
}

interface VaultSealedTable {
  readonly key_id: string;
  readonly sealed: Uint8Array<ArrayBuffer>;
}

export type VaultTables = CheckedTables<
  Readonly<{
    vault_entries: VaultEntryTable;
    vault_groups: VaultGroupTable;
    vault_sealed: VaultSealedTable;
  }>
>;

export type VaultState = 'pending' | 'ready' | 'forgotten';

export interface VaultSettings {
  readonly defaultGroup: string;
  readonly pendingNoticeAfterMs: number;
  readonly dumpsKept: number;
}

export interface VaultContext {
  readonly log: Log;
  readonly clock: Clock;
  readonly definitions: () => Definitions;
  readonly settings: VaultSettings;

  // keys the digest of a request, so a binding holds no unkeyed hash of a secret
  readonly bindingKey: CryptoKey;
}

export function toVaultSettings(config: VaultConfig): VaultSettings {
  return {
    defaultGroup: config.default_group,
    pendingNoticeAfterMs: config.pending_notice_after,
    dumpsKept: config.dumps_kept,
  };
}

// The queries of the vault read through the writer's handle, or through a transaction when one is given
export type VaultRowReader = Log['writer']['db'] | WriteTransaction;
