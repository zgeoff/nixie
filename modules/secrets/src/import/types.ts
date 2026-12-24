import type { SignIn } from '../service/attach-use.ts';
import type { Sites } from '../types.ts';

interface EarlierSecret {
  // The feature and the type of its use that hold the secret from now on.
  readonly feature: string;
  readonly type: string;
  readonly label: string;

  // Of the record that it belongs to, for the mark that takes the value's place.
  readonly shortID?: string | null;
  readonly sites: Sites;
}

interface OpenSecret extends EarlierSecret {
  readonly value: string;
  readonly signIn?: SignIn;
  readonly sealed?: undefined;
}

export interface SealedByLock {
  // Under the entry's key, as base64url: a 12-byte IV, then the AES-GCM ciphertext and tag.
  readonly value: string;

  // The ID that the earlier nixie bound the value to.
  readonly boundTo: string;

  // The entry's key, sealed to the public half of the lock. null for an entry that only a passkey of
  // the earlier nixie opens.
  readonly key: string | null;
}

interface LockedSecret extends EarlierSecret {
  readonly sealed: SealedByLock;
  readonly value?: undefined;
}

export type ImportedSecret = OpenSecret | LockedSecret;

// The key pair of an earlier nixie's locks. Each text is base64url.
export interface ImportedLock {
  readonly publicKey: string;

  // What the recovery code derived its key with.
  readonly salt: string;

  // null when no recovery code was made
  readonly recoveryCopy: string | null;
}

export interface KeptImport {
  readonly kept: readonly ImportedSecret[];

  // null when nothing is locked
  readonly lock: ImportedLock | null;

  // Whose act the import is, and when.
  readonly actorID: string;
  readonly atMs: number;

  // The ID source of the distribution.
  readonly newID: () => string;
}
