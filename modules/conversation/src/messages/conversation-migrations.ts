import type { Migration } from '@heynixie/kernel';
import type { Kysely } from 'kysely';
import { sql } from 'kysely';

export const CONVERSATION_MIGRATIONS: readonly Migration[] = [
  { name: 'create-messages', up: createMessageTables },
];

async function createMessageTables(db: Kysely<unknown>): Promise<void> {
  await db.schema
    .createTable('conversation_messages')
    .addColumn('message_id', 'text', (column) => column.primaryKey())
    .addColumn('event_id', 'text', (column) => column.notNull().unique())
    .addColumn('seq', 'integer', (column) => column.notNull().unique())
    .addColumn('at_ms', 'integer', (column) => column.notNull())
    .addColumn('author_kind', 'text', (column) =>
      column.notNull().check(sql`author_kind in ('actor', 'sender')`),
    )
    .addColumn('author', 'text', (column) => column.notNull())
    .addColumn('short_id', 'text')
    .addColumn('forgotten', 'integer', (column) => column.notNull().check(sql`forgotten in (0, 1)`))
    .modifyEnd(sql`strict`)
    .execute();

  await db.schema
    .createTable('conversation_sources')
    .addColumn('message_id', 'text', (column) => column.notNull())
    .addColumn('source_type', 'text', (column) => column.notNull())
    .addColumn('source_id', 'text', (column) => column.notNull())
    .addPrimaryKeyConstraint('conversation_sources_key', ['message_id', 'source_type', 'source_id'])
    .modifyEnd(sql`strict`)
    .execute();

  await db.schema
    .createTable('conversation_deliveries')
    .addColumn('sender', 'text', (column) => column.notNull())
    .addColumn('key_digest', 'text', (column) => column.notNull())
    .addColumn('message_id', 'text', (column) => column.notNull())
    .addPrimaryKeyConstraint('conversation_deliveries_key', ['sender', 'key_digest'])
    .modifyEnd(sql`strict`)
    .execute();

  await db.schema
    .createTable('conversation_posts')
    .addColumn('actor_id', 'text', (column) => column.notNull())
    .addColumn('key_digest', 'text', (column) => column.notNull())
    .addColumn('message_id', 'text', (column) => column.notNull())
    .addPrimaryKeyConstraint('conversation_posts_key', ['actor_id', 'key_digest'])
    .modifyEnd(sql`strict`)
    .execute();
}
