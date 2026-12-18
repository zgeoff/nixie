import type { Kysely } from 'kysely';

// The code and the handle stay sealed in the event.
export async function createSignInTable(db: Kysely<unknown>): Promise<void> {
  await db.schema
    .createTable('models_sign_in')
    .addColumn('subject_id', 'text', (column) => column.primaryKey())
    .addColumn('state', 'text', (column) => column.notNull())
    .addColumn('event_id', 'text', (column) => column.notNull())
    .addColumn('every_ms', 'integer', (column) => column.notNull())
    .addColumn('expires_at_ms', 'integer', (column) => column.notNull())
    .execute();
}
