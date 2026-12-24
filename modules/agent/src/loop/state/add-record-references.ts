import type { Kysely } from 'kysely';

// Keeps what each record copies or quotes beside its row, and finds a thread's records of one kind.
// The projection's new version fills the column of older rows.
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
