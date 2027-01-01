import type { Kysely } from 'kysely';
import { sql } from 'kysely';

export async function createCallsTables(db: Kysely<unknown>): Promise<void> {
  await db.schema
    .createTable('calls_calls')
    .addColumn('call_id', 'text', (column) => column.primaryKey().notNull())
    .addColumn('thread_id', 'text', (column) => column.notNull().unique())
    .addColumn('state', 'text', (column) => column.notNull())
    .addColumn('opened_event_id', 'text', (column) => column.notNull())
    .addColumn('opened_seq', 'integer', (column) => column.notNull())
    .addColumn('opened_at_ms', 'integer', (column) => column.notNull())
    .addColumn('started_by', 'text', (column) => column.notNull())
    .addColumn('rung_by', 'text')
    .addColumn('session_id', 'text')
    .addColumn('tab_id', 'text')
    .addColumn('model', 'text', (column) => column.notNull())
    .addColumn('voice', 'text', (column) => column.notNull())
    .addColumn('dollars_per_minute', 'real')
    .addColumn('ring_ends_at_ms', 'integer')
    .addColumn('live_at_ms', 'integer')
    .addColumn('minutes', 'integer', (column) => column.notNull())
    .addColumn('ended_at_ms', 'integer')
    .addColumn('ended_by', 'text')
    .addColumn('parent_thread_id', 'text', (column) => column.notNull().defaultTo(''))
    .addColumn('agent_id', 'text')
    .addColumn('agent_inbox_id', 'text', (column) => column.notNull().defaultTo(''))
    .modifyEnd(sql`strict`)
    .execute();

  await db.schema
    .createIndex('calls_calls_by_seq')
    .on('calls_calls')
    .column('opened_seq')
    .execute();

  await db.schema
    .createTable('calls_speech')
    .addColumn('id', 'integer', (column) => column.primaryKey().check(sql`id = 1`))
    .addColumn('subject_id', 'text', (column) => column.notNull())
    .addColumn('key_ref', 'text', (column) => column.notNull())
    .addColumn('action_id', 'text', (column) => column.notNull())
    .modifyEnd(sql`strict`)
    .execute();
}
