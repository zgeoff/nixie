import type { Kysely } from 'kysely';

// Adds a column for what each record copied or quoted, which a later migration drops, and an index
// that finds a thread's records of one kind.
export async function addRecordReferences(db: Kysely<unknown>): Promise<void> {
  await db.schema
    .alterTable('agent_records')
    .addColumn('references_json', 'text', (column) => column.notNull().defaultTo('[]'))
    .execute();

  await db.schema
    .createIndex('agent_records_thread_kind')
    .on('agent_records')
    .columns(['thread_id', 'kind', 'seq'])
    .execute();
}
