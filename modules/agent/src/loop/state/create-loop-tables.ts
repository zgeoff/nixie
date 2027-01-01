import type { Kysely } from 'kysely';
import { sql } from 'kysely';

// The rows hold structure only: kinds, IDs, counts and outcomes. Every word stays sealed in its
// event, and a turn reads it from there.
export async function createLoopTables(db: Kysely<unknown>): Promise<void> {
  await db.schema
    .createTable('agent_records')
    .addColumn('event_id', 'text', (column) => column.primaryKey())
    .addColumn('seq', 'integer', (column) => column.notNull().unique())
    .addColumn('at_ms', 'integer', (column) => column.notNull())
    .addColumn('thread_id', 'text', (column) => column.notNull())
    .addColumn('kind', 'text', (column) => column.notNull())
    .addColumn('clear_json', 'text', (column) => column.notNull())
    .addColumn('erased', 'integer', (column) => column.notNull().check(sql`erased IN (0, 1)`))
    .execute();

  await db.schema
    .createIndex('agent_records_thread')
    .on('agent_records')
    .columns(['thread_id', 'seq'])
    .execute();

  await db.schema
    .createIndex('agent_records_thread_kind')
    .on('agent_records')
    .columns(['thread_id', 'kind', 'seq'])
    .execute();
}
