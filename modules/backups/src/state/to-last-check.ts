import type { BackupsTables, LastCheck } from '../types.ts';

// The check that the row records, or null when there is no row or it has none.
export function toLastCheck(row: BackupsTables['backups_sets'] | undefined): LastCheck | null {
  return row === undefined || row.check_outcome === null || row.checked_at_ms === null
    ? null
    : { setID: row.set_id, outcome: row.check_outcome, atMs: row.checked_at_ms };
}
