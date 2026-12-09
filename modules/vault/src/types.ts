import type { Clock } from '@heynixie/clock';
import type { SecretGuard } from '@heynixie/connectors/computer';
import type { CheckedTables } from '@heynixie/db/migration';
import type { GuardedValue } from '@heynixie/egress/credential';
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

  // the key store ID of the entry key sealed to the lock public key; null for an unlocked entry and
  // for a locked entry whose secret key is wrapped for each of its own passkeys
  readonly entry_key_id: string | null;
}

// The vault's one lock key pair, in a single row that the salt's record makes
interface VaultLockTable {
  readonly id: number;

  // the vault salt: 32 random bytes, the PRF input of every lock copy
  readonly salt: Uint8Array<ArrayBuffer>;

  // the lock public key in the SubjectPublicKeyInfo form; null until a first setup
  readonly public_key: Uint8Array<ArrayBuffer> | null;

  // the key store ID of the lock private key wrapped under the recovery code; null with the public
  // key
  readonly recovery_key_id: string | null;
}

// One passkey's copy of the lock private key, which the web client wrapped under that passkey's PRF
// output. The wrapped bytes sit in the key store under key_id, a random ID.
interface VaultLockCopyTable {
  readonly credential_id: string;
  readonly key_id: string;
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

// The columns of a passkey that the vault reads: its ID, and whether the credential is still live
interface VaultPasskeyView {
  readonly passkey_id: string;
  readonly credential_id: string;
  readonly revoked_at: number | null;
}

export type VaultTables = CheckedTables<
  Readonly<{
    vault_entries: VaultEntryTable;
    vault_groups: VaultGroupTable;
    vault_key_marks: VaultKeyMarkTable;
    locked_wrappers: LockedWrapperTable;
    vault_lock: VaultLockTable;
    vault_lock_copies: VaultLockCopyTable;
    passkeys: VaultPasskeyView;
  }>,
  'passkeys'
>;

// What a key store row of the vault holds: the label, a secret plain or sealed under its entry key,
// that key wrapped under a passkey's PRF output or sealed to the lock public key, or the lock
// private key as the web client wrapped it for one passkey or under the recovery code
export type SealedColumn =
  | 'label'
  | 'secret'
  | 'locked_secret'
  | 'locked_wrapper'
  | 'entry_key'
  | 'lock_copy'
  | 'recovery_copy';

export type VaultState = 'pending' | 'ready' | 'forgotten';

export interface VaultSettings {
  readonly defaultGroup: string;
  readonly pendingNoticeAfterMs: number;
  readonly dumpsKept: number;

  // the length under which nixie can't redact a password, so a shorter one saves with a warning
  readonly redactMinChars: number;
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

export function toVaultSettings(config: VaultConfig, redactMinChars: number): VaultSettings {
  return {
    redactMinChars,
    defaultGroup: config.default_group,
    pendingNoticeAfterMs: config.pending_notice_after,
    dumpsKept: config.dumps_kept,
  };
}

// The queries of the vault read through the writer's handle, or through a transaction when one is given
export type VaultRowReader = Log['writer']['db'] | WriteTransaction;

interface HeldSecretScan {
  // the whole request
  readonly text: string;

  // the parts of the request that a form sends a card's code in
  readonly codeText: string;
}

export interface VaultGuard extends SecretGuard {
  // the length under which a text secret is never matched
  readonly minChars: number;

  // Each secret of the vault that it holds open, with the marker that stands where a scrub cuts it,
  // before the minimum length leaves any out. The recorder scrubs every tool result with them.
  readonly readGuardedValues: () => Promise<readonly GuardedValue[]>;

  // The scrubber of the vault's secrets and these extra values, such as a password that a fill
  // typed and that no entry holds. A value shorter than the minimum is left in.
  readonly readScrubber: (extra?: readonly GuardedValue[]) => Promise<(text: string) => string>;

  // Whether a request holds a vault secret: any secret but a card's code in its text, or a card's
  // code in its code text, because a path or a header may hold a code's few digits by chance
  readonly probeSecretHeld: (scan: HeldSecretScan) => Promise<boolean>;
}
