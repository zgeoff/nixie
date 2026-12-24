import type { Kysely } from 'kysely';

// A step looks for what was forgotten several times, and a long thread has few such records.
export async function addErasedIndex(db: Kysely<unknown>): Promise<void> {
  await db.schema
    .createIndex('agent_records_erased')
    .on('agent_records')
    .columns(['thread_id', 'erased'])
    .execute();
}
