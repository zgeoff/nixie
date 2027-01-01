import type { Migration } from '@heynixie/kernel';
import type { Kysely } from 'kysely';
import { sql } from 'kysely';

export const NOTEBOOK_MIGRATIONS: readonly Migration[] = [
  { name: 'create-notebook', up: createNotebookTables },
];

async function createNotebookTables(db: Kysely<unknown>): Promise<void> {
  await db.schema
    .createTable('notebook_notes')
    .addColumn('note_id', 'text', (column) => column.primaryKey())
    .addColumn('edited_at_ms', 'integer', (column) => column.notNull())
    .addColumn('is_private', 'integer', (column) =>
      column.notNull().check(sql`is_private in (0, 1)`),
    )
    .addColumn('retire_at_ms', 'integer')
    .addColumn('read_at_ms', 'integer')
    .modifyEnd(sql`strict`)
    .execute();

  await db.schema
    .createTable('notebook_links')
    .addColumn('event_id', 'text', (column) => column.primaryKey())
    .addColumn('from_id', 'text', (column) => column.notNull())
    .addColumn('item', 'integer')
    .addColumn('to_type', 'text', (column) => column.notNull())
    .addColumn('to_id', 'text', (column) => column.notNull())
    .addColumn('type', 'text', (column) => column.notNull())
    .addColumn('at_ms', 'integer', (column) => column.notNull())
    .modifyEnd(sql`strict`)
    .execute();

  await db.schema
    .createIndex('notebook_links_from')
    .on('notebook_links')
    .columns(['from_id', 'to_type', 'to_id'])
    .execute();

  await db.schema
    .createIndex('notebook_links_to')
    .on('notebook_links')
    .columns(['to_type', 'to_id'])
    .execute();
}
