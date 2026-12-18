import type { Kysely } from 'kysely';

// The code and the handle stay sealed in the event.
export async function createConnectTables(db: Kysely<unknown>): Promise<void> {
  await db.schema
    .createTable('models_sign_in')
    .addColumn('provider', 'text', (column) => column.primaryKey())
    .addColumn('subject_id', 'text', (column) => column.notNull())
    .addColumn('state', 'text', (column) => column.notNull())
    .addColumn('event_id', 'text', (column) => column.notNull())
    .addColumn('every_ms', 'integer', (column) => column.notNull())
    .addColumn('expires_at_ms', 'integer', (column) => column.notNull())
    .execute();

  await db.schema
    .createTable('models_taken_key')
    .addColumn('provider', 'text', (column) => column.primaryKey())
    .addColumn('digest', 'text', (column) => column.notNull())
    .execute();
}
