// The key pair of an earlier nixie's locks. Each text is base64url.
export interface ImportedLock {
  readonly publicKey: string;

  // What the recovery code derived its key with.
  readonly salt: string;

  // null when no recovery code was made
  readonly recoveryCopy: string | null;
}

// The private half of the pair under the key that one passkey gives, as base64url.
export interface ImportedCopy {
  // The ID that the passkey has here.
  readonly passkeyID: string;
  readonly copy: string;
}

interface ImportedKey {
  // Of the secret that the key seals, for a refusal.
  readonly label: string;

  // The secret's key, sealed to the public half of the lock. null for a secret that only a passkey of
  // the earlier nixie opens.
  readonly key: string | null;
}

interface ImportAct {
  // Whose act the import is, and when.
  readonly actorID: string;
  readonly atMs: number;

  // The ID source of the distribution.
  readonly newID: () => string;
}

export interface LocksImport extends ImportAct {
  readonly lock: ImportedLock | null;
  readonly copies: readonly ImportedCopy[];

  // One for each locked secret.
  readonly keys: readonly ImportedKey[];
}

// When the earlier nixie wrote something, who did it there, and the old event that says so.
interface EarlierAct {
  readonly atMs: number;
  readonly actorID: string;
  readonly sourceEventID: string | null;
}

export interface ImportedGroup {
  readonly groupID: string;
  readonly shortID: string;
  readonly name: string;
  readonly isDefault: boolean;
  readonly added: EarlierAct;
}

type ImportedValue =
  | { readonly kind: 'password'; readonly password: string }
  | {
      readonly kind: 'locked';
      readonly holds: 'card' | 'password';
      readonly key: string | null;

      // The password, or a card as JSON of its number, expiry and code. It is sealed under the entry's
      // own key: a 12-byte IV, then the AES-GCM ciphertext and tag, as base64url.
      readonly value: string;

      // The ID that the earlier nixie bound the value to.
      readonly boundTo: string;
    }
  | {
      readonly kind: 'card';
      readonly number: string;
      readonly expiry: string;
      readonly code: string;
    };

// A sign-up that never finished: when nixie would first say so, or that it has said so.
type ImportedNotice = { readonly kind: 'due'; readonly atMs: number } | { readonly kind: 'given' };

export interface ImportedEntry {
  readonly entryID: string;
  readonly shortID: string;
  readonly groupID: string;
  readonly isAssistantOwned: boolean;
  readonly version: number;
  readonly added: EarlierAct;
  readonly label: string;
  readonly username: string | null;
  readonly sites: readonly string[];

  // null for an entry that signs in
  readonly pending: ImportedNotice | null;
  readonly value: ImportedValue;
}

// An entry that the earlier nixie forgot. It keeps its ID and its group, and no word.
export interface ImportedForgotten extends Pick<
  ImportedEntry,
  'added' | 'entryID' | 'groupID' | 'isAssistantOwned' | 'shortID'
> {
  readonly kind: 'card' | 'password';
}

export interface VaultImport extends ImportAct {
  readonly groups: readonly ImportedGroup[];

  // Ones that changed last at the end.
  readonly entries: readonly ImportedEntry[];
  readonly forgotten: readonly ImportedForgotten[];
  readonly lock: ImportedLock | null;
  readonly copies: readonly ImportedCopy[];
}
