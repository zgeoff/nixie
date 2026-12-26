import type { BackupsTables, NumberedSet } from '../types.ts';

// The row of a set that was staged, or null for one that the user asked for and nixie has not made.
export function toNumberedSet(row: BackupsTables['backups_sets']): NumberedSet | null {
  return row.state === 'asked' ||
    row.set_number === null ||
    row.log_seq === null ||
    row.staged_at_ms === null
    ? null
    : {
        setID: row.set_id,
        state: row.state,
        set: row.set_number,
        logSeq: row.log_seq,
        stagedAtMs: row.staged_at_ms,
        receivedAtMs: row.received_at_ms,
        receivedEventID: row.received_event_id,
      };
}
