import type { Kysely } from 'kysely';

export async function createNoticeTables(db: Kysely<unknown>): Promise<void> {
  await db.schema
    .createTable('kernel_notices')
    .addColumn('notice_id', 'text', (column) => column.primaryKey())
    .addColumn('action_id', 'text', (column) => column.notNull())
    .addColumn('state', 'text', (column) => column.notNull())
    .addColumn('attempts', 'integer', (column) => column.notNull())
    .addColumn('next_attempt_at_ms', 'integer', (column) => column.notNull())
    .addColumn('last_reason', 'text')
    .addColumn('queued_event_id', 'text', (column) => column.notNull())
    .execute();

  await db.schema
    .createIndex('kernel_notices_due')
    .on('kernel_notices')
    .columns(['state', 'next_attempt_at_ms'])
    .execute();
}
