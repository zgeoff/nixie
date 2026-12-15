import type { Transaction } from 'kysely';
import { sql } from 'kysely';

// Restore the first tool's effect as an older release would have stored it.
export async function seedSnapshotWithNote(tx: Transaction<unknown>, hash: string): Promise<void> {
  await sql`update definition_snapshots
    set form = json_set(form, '$.policy.tools[0].effects', json_array('note'))
    where snapshot_hash = ${hash}`.execute(tx);
}
