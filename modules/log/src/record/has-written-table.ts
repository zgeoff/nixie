import type { CommitSummary } from '../types';

// Whether the commit wrote one of the tables, counting a commit whose tables are unknown as one
// that did.
export function hasWrittenTable(commit: CommitSummary, tables: readonly string[]): boolean {
  const written = commit.tables;

  return written === null || tables.some((table) => written.has(table));
}
