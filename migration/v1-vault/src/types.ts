import type { ImportedCopy, ImportedLock } from '@heynixie/vault/import';

// The records that v1 wrote as it added a group or an entry; null when v1 no longer holds it, as
// after a reset.
interface V1Added {
  readonly addedSequence: number | null;
  readonly addedAtMs: number | null;
}

export interface V1Group extends V1Added {
  readonly groupID: string;
  readonly shortID: string;
  readonly name: string;
  readonly isDefault: boolean;
}

export interface V1EntryRow extends V1Added {
  readonly entryID: string;

  // v1's short ID of the entry, which its tools and its records name
  readonly account: string;
  readonly kind: 'card' | 'password';
  readonly groupID: string;
  readonly isLocked: boolean;
  readonly isAssistantOwned: boolean;
  readonly sites: readonly string[];
  readonly username: string | null;
  readonly labelKeyID: string;
  readonly secretKeyID: string;

  // null for an unlocked entry, and for one that v1 locked for each passkey apart
  readonly entryKeyID: string | null;
  readonly version: number;
  readonly state: 'forgotten' | 'pending' | 'ready';
  readonly createdAtMs: number | null;

  // whether v1 said that the sign-up is unfinished
  readonly isNoticed: boolean;

  // whether a sign-up of the assistant's added it
  readonly isSignUp: boolean;
}

export type V1Value =
  | { readonly kind: 'password'; readonly password: string }
  | {
      readonly kind: 'locked';
      readonly holds: 'card' | 'password';
      readonly key: string | null;
      readonly value: string;
      readonly boundTo: string;
    }
  | {
      readonly kind: 'card';
      readonly number: string;
      readonly expiry: string;
      readonly code: string;
    };

export interface V1Entry {
  readonly row: V1EntryRow;
  readonly label: string;
  readonly value: V1Value;
}

interface V1LockRow {
  readonly salt: Uint8Array;
  readonly publicKey: Uint8Array | null;
  readonly recoveryKeyID: string | null;
}

// A passkey's copy of the lock's key, under the ID that the passkey keeps here.
export interface V1CopyRow {
  readonly passkeyID: string | null;
  readonly keyID: string;
  readonly isLive: boolean;
}

export interface V1VaultRows {
  readonly groups: readonly V1Group[];

  // The one that changed last at the end.
  readonly entries: readonly V1EntryRow[];
  readonly lock: V1LockRow | null;
  readonly copies: readonly V1CopyRow[];
  readonly wrapperCount: number;

  // pages that v1 kept of a fill that failed
  readonly pageCount: number;
}

// v1's vault with every value opened that v1 could open itself.
export interface V1Vault {
  readonly rows: V1VaultRows;
  readonly entries: readonly V1Entry[];

  // null when nothing is locked
  readonly lock: ImportedLock | null;
  readonly copies: readonly ImportedCopy[];
}
