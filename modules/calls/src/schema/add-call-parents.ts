import type { Kysely } from 'kysely';

// The projection fills each column as it rebuilds.
export async function addCallParents(db: Kysely<unknown>): Promise<void> {
  await db.schema
    .alterTable('calls_calls')
    .addColumn('parent_thread_id', 'text', (column) => column.notNull().defaultTo(''))
    .execute();

  await db.schema.alterTable('calls_calls').addColumn('agent_id', 'text').execute();

  await db.schema
    .alterTable('calls_calls')
    .addColumn('agent_inbox_id', 'text', (column) => column.notNull().defaultTo(''))
    .execute();
}
