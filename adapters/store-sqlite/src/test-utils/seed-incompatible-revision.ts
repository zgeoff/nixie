import type { Database } from 'bun:sqlite';
import invariant from 'tiny-invariant';

// A different release created its event log with different SQL at position zero.
export function seedIncompatibleRevision(db: Database): void {
  const changed = db.run(
    "UPDATE storage_revisions SET checksum = 'different' WHERE owner = 'events' AND position = 0",
  );

  invariant(changed.changes === 1, 'the database has an event log revision');
}
