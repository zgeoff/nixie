export interface LedgerEntry {
  readonly owner: string;
  readonly name: string;
  readonly kinds: readonly string[];
}
