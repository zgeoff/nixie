// The key pair of an earlier nixie's locks. Each text is base64url.
export interface ImportedLock {
  readonly publicKey: string;

  // What the recovery code derived its key with.
  readonly salt: string;

  // null when no recovery code was made
  readonly recoveryCopy: string | null;
}

export interface ImportedKey {
  // Of the secret that the key seals, for a refusal.
  readonly label: string;

  // The secret's key, sealed to the public half of the lock. null for a secret that only a passkey of
  // the earlier nixie opens.
  readonly key: string | null;
}

export interface LocksImport {
  readonly lock: ImportedLock | null;

  // One for each locked secret.
  readonly keys: readonly ImportedKey[];

  // Whose act the import is, and when.
  readonly actorID: string;
  readonly atMs: number;

  // The ID source of the distribution.
  readonly newID: () => string;
}
