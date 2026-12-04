// What the vault implements for the credential store: the entry's removal counter and its secret.
export interface VaultBackend {
  readonly readRemovalCounter: (entryID: string) => Promise<number>;

  // The opened secret, or null when the entry is forgotten or its key is gone. A read for a device
  // is a reveal, which the backend records with the device and never the secret.
  readonly readSecret: (entryID: string, reader: VaultReader) => Promise<string | null>;
}

export type VaultReader =
  | { readonly kind: 'reveal'; readonly device: string }
  | { readonly kind: 'fill' };
