import type { Kysely } from 'kysely';

export async function createSendTables(db: Kysely<unknown>): Promise<void> {
  await db.schema
    .createTable('kernel_sends')
    .addColumn('send_id', 'text', (column) => column.primaryKey())
    .addColumn('action_id', 'text', (column) => column.notNull())
    .addColumn('operation', 'text', (column) => column.notNull())
    .addColumn('state', 'text', (column) => column.notNull())
    .addColumn('queued_at_ms', 'integer', (column) => column.notNull())
    .addColumn('attempts', 'integer', (column) => column.notNull())
    .addColumn('refused_count', 'integer', (column) => column.notNull())
    .addColumn('asked_count', 'integer', (column) => column.notNull())
    .addColumn('unknown_streak', 'integer', (column) => column.notNull())
    .addColumn('key_first_attempt_at_ms', 'integer')
    .addColumn('last_attempt_at_ms', 'integer')
    .addColumn('asked_at_ms', 'integer')
    .addColumn('next_attempt_at_ms', 'integer')
    .addColumn('answered_at_ms', 'integer')
    .addColumn('held_by', 'text')
    .addColumn('owner_retry_at_ms', 'integer')
    .addColumn('committed_event_id', 'text', (column) => column.notNull())
    .addColumn('outcome_event_id', 'text')
    .addColumn('given_event_id', 'text')
    .addColumn('uses', 'text')
    .execute();

  await db.schema
    .createIndex('kernel_sends_due')
    .on('kernel_sends')
    .columns(['state', 'next_attempt_at_ms'])
    .execute();
}
