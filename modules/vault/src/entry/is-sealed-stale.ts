interface SealedEntry {
  readonly is_locked: number;
  readonly secret_key_id: string;
}

// A new secret that was sealed for a locked entry is stale once the entry's key differs, and one that
// was sealed plain is stale once the entry is locked
export function isSealedStale(entry: SealedEntry, expectedKeyID: string | null): boolean {
  return expectedKeyID === null ? entry.is_locked === 1 : entry.secret_key_id !== expectedKeyID;
}
