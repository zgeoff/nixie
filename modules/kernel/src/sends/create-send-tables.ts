import type { Kysely } from 'kysely';
import { sql } from 'kysely';

export async function createSendTables(db: Kysely<unknown>): Promise<void> {
  await db.schema
    .createTable('kernel_sends')
    .addColumn('send_id', 'text', (column) => column.primaryKey())
    .addColumn('action_id', 'text', (column) => column.notNull())
    .addColumn('operation', 'text', (column) => column.notNull())
    .addColumn('state', 'text', (column) => column.notNull())
    .addColumn('queued_at_ms', 'integer', (column) => column.notNull())
    .addColumn('attempts', 'integer', (column) => column.notNull())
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
    .addColumn('retry', 'text')
    .addColumn('may_have_gone', 'integer', (column) => column.notNull().defaultTo(0))
    .addColumn('refused_keys', 'integer', (column) => column.notNull().defaultTo(0))
    .addColumn('is_restored', 'integer', (column) => column.notNull().defaultTo(0))
    .addColumn('failed_looks', 'integer', (column) => column.notNull().defaultTo(0))
    .addColumn('send_key', 'text')
    .addColumn('brought_by', 'text')
    .addColumn('found_digest', 'text')
    .addColumn('when_unknown', 'text', (column) => column.notNull().defaultTo('ask'))
    .addColumn('asked_midway_at_ms', 'integer')
    .addColumn('last_seq', 'integer', (column) => column.notNull().defaultTo(0))
    .execute();

  await db.schema
    .createIndex('kernel_sends_due')
    .on('kernel_sends')
    .columns(['state', 'next_attempt_at_ms'])
    .execute();

  await db.schema
    .createIndex('kernel_sends_found')
    .on('kernel_sends')
    .column('found_digest')
    .where(sql.ref('found_digest'), 'is not', null)
    .execute();

  await db.schema
    .createIndex('kernel_sends_action')
    .on('kernel_sends')
    .column('action_id')
    .execute();
}
