export interface LedgerEntry {
  readonly owner: string;
  readonly name: string;
  readonly kinds: readonly string[];
}

// Shared by the whole replays of one sync. Null means the first replay needs to check the log.
export interface ReplayLog {
  readonly kind: 'whole';
  isEmpty: boolean | null;
}
