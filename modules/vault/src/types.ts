import type { Clock } from '@heynixie/clock';
import type { SecretGuard } from '@heynixie/connectors/computer';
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

  // when the entry was added, in epoch milliseconds; null for an entry added before the column
  readonly created_at: number | null;

  // 1 once the notice for a pending entry went out
  readonly is_noticed: number;

  // a card entry's HMAC of its number, which is the only form of the number that a record holds;
  // null for any other entry
  readonly fingerprint: string | null;

  // a JSON array of the payment frames a card's page may fill
  readonly frame_origins: string;

  // the ISO code the card bills in, or null
  readonly currency: string | null;

  // the name of the card's own spend budget in the ledger; null for any other entry
  readonly budget: string | null;
}

interface VaultGroupTable {
  readonly group_id: string;

  // the group's short ID, the only ID a rule and the model read
  readonly short_id: string;
  readonly name: string;
  readonly is_default: number;
  readonly updated_sequence: number;
}

// A key that a write made or is about to remove. A start removes each one that is still marked.
interface VaultKeyMarkTable {
  readonly key_id: string;
  readonly marked_at: number;
}

// One copy of a locked entry's secret key, wrapped under the PRF output of one passkey. The wrapped
// bytes sit in the key store under key_id, a random ID, so a forget captures them.
interface LockedWrapperTable {
  readonly entry_id: string;
  readonly credential_id: string;
  readonly key_id: string;

  // the PRF input; every wrapper of one entry holds the same salt
  readonly salt: string;
}

// The columns of a passkey that the vault reads: whether the credential is still live
interface VaultPasskeyView {
  readonly credential_id: string;
  readonly revoked_at: number | null;
}

export type VaultTables = CheckedTables<
  Readonly<{
    vault_entries: VaultEntryTable;
    vault_groups: VaultGroupTable;
    vault_key_marks: VaultKeyMarkTable;
    locked_wrappers: LockedWrapperTable;
    passkeys: VaultPasskeyView;
  }>,
  'passkeys'
>;

// What a key store row of the vault holds: the label, the secret of an unlocked entry, the secret
// of a locked entry sealed under its secret key, or a copy of that key wrapped under a passkey's
// PRF output
export type SealedColumn = 'label' | 'secret' | 'locked_secret' | 'locked_wrapper';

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

  // makes the short ID of an entry or a group, which the model reads
  readonly createShortID: () => string;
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

export interface HeldSecretScan {
  // the whole request
  readonly text: string;

  // the parts of the request that a form sends a card's code in
  readonly codeText: string;
}

export interface VaultGuard extends SecretGuard {
  // Whether a request holds a vault secret: any secret but a card's code in its text, or a card's
  // code in its code text, because a path or a header may hold a code's few digits by chance
  readonly probeSecretHeld: (scan: HeldSecretScan) => Promise<boolean>;
}
