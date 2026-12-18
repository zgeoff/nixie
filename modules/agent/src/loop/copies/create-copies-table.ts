import type { Kysely } from 'kysely';

// Which request each kept copy is of. The words are in the file alone.
export async function createCopiesTable(db: Kysely<unknown>): Promise<void> {
  await db.schema
    .createTable('agent_copies')
    .addColumn('copy_id', 'text', (column) => column.primaryKey())
    .addColumn('event_id', 'text', (column) => column.notNull().unique())
    .addColumn('thread_id', 'text', (column) => column.notNull())
    .addColumn('turn_id', 'text', (column) => column.notNull())
    .addColumn('request_id', 'text', (column) => column.notNull())
    .addColumn('file_id', 'text', (column) => column.notNull())
    .addColumn('bytes', 'integer', (column) => column.notNull())
    .addColumn('at_ms', 'integer', (column) => column.notNull())
    .execute();
}
