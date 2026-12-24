import { LOCK_SUBJECT_TYPE } from './constants.ts';
import type { LocksWriteTx } from './types.ts';

type LockPartTable =
  | 'secrets_lock_pair'
  | 'secrets_recovery_copy'
  | 'secrets_lock_copies'
  | 'secrets_locks';

// Forgets a sealed part of the lock by its row, which goes with it. A backup is then due, so that the
// part leaves the backups too.
export async function writeLockPartEnd(
  tx: LocksWriteTx,
  table: LockPartTable,
  eventID: string,
): Promise<void> {
  const row = await tx.db
    .selectFrom(table)
    .select('subject_id')
    .where('event_id', '=', eventID)
    .executeTakeFirst();

  if (row !== undefined) {
    await tx.forget({ type: LOCK_SUBJECT_TYPE, id: row.subject_id });
  }
}
