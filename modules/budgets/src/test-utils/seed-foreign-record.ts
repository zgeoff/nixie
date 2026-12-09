import { withWriteTransaction } from '@heynixie/log/records';
import type { Writer } from '@heynixie/log/storage';
import { sql } from 'kysely';

// Writes the row of a record whose kind the budgets module cannot name, such as a meter read of the
// tasks module, on the thread of task-1. Nothing folds it until a rebuild.
export async function seedForeignRecord(
  writer: Writer,
  kind: string,
  payload: object,
): Promise<void> {
  await withWriteTransaction(writer, async (tx) => {
    await sql`insert into records (recorded_at, kind, thread, snapshot_hash, payload)
      values (1, ${kind}, 'task-1', 'sha256:aa11', ${JSON.stringify(payload)})`.execute(tx);
  });
}
