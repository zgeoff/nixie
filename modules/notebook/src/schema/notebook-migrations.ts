import type { Migration } from '@heynixie/kernel';
import type { Kysely } from 'kysely';
import { sql } from 'kysely';

// Released revisions never change; add a new one at the end for each change.
export const NOTEBOOK_MIGRATIONS: readonly Migration[] = [
  { name: 'create-notebook', up: createNotebookTables },
  { name: 'create-note-rows', up: createNoteRows },
  {
    name: 'drop-opened-time',
    up: async (db) => {
      await db.schema.alterTable('notebook_notes').dropColumn('opened_at_ms').execute();
    },
  },
];

async function createNotebookTables(db: Kysely<unknown>): Promise<void> {
  await db.schema
    .createTable('notebook_notes')
    .addColumn('note_id', 'text', (column) => column.primaryKey())
    .addColumn('state', 'text', (column) =>
      column.notNull().check(sql`state in ('active', 'retired', 'forgotten')`),
    )
    .addColumn('is_private', 'integer', (column) =>
      column.notNull().check(sql`is_private in (0, 1)`),
    )
    .addColumn('created_at_ms', 'integer', (column) => column.notNull())
    .addColumn('edited_at_ms', 'integer', (column) => column.notNull())
    .addColumn('retired_at_ms', 'integer')
    .addColumn('forgotten_at_ms', 'integer')
    .modifyEnd(sql`strict`)
    .execute();

  await db.schema
    .createIndex('notebook_notes_listing')
    .on('notebook_notes')
    .columns(['state', 'edited_at_ms desc', 'note_id'])
    .execute();

  await db.schema
    .createIndex('notebook_notes_edited')
    .on('notebook_notes')
    .columns(['edited_at_ms desc', 'note_id'])
    .execute();

  await db.schema
    .createTable('notebook_version_privacy')
    .addColumn('event_id', 'text', (column) => column.primaryKey())
    .addColumn('note_id', 'text', (column) => column.notNull())
    .addColumn('is_private', 'integer', (column) =>
      column.notNull().check(sql`is_private in (0, 1)`),
    )
    .addColumn('copied_from', 'text')
    .modifyEnd(sql`strict`)
    .execute();

  await db.schema
    .createIndex('notebook_version_privacy_source')
    .on('notebook_version_privacy')
    .column('copied_from')
    .execute();

  await db.schema
    .createTable('notebook_links')
    .addColumn('link_id', 'text', (column) => column.primaryKey())
    .addColumn('from_note_id', 'text', (column) => column.notNull())
    .addColumn('target_kind', 'text', (column) =>
      column.notNull().check(sql`target_kind in ('note', 'event')`),
    )
    .addColumn('target_id', 'text', (column) => column.notNull())
    .addColumn('type', 'text', (column) => column.notNull())
    .addColumn('at_ms', 'integer', (column) => column.notNull())
    .addColumn('copied_from', 'text')
    .addColumn('target_note_id', 'text')
    .modifyEnd(sql`strict`)
    .execute();

  for (const [name, columns] of [
    ['notebook_links_from', ['from_note_id']],
    ['notebook_links_target', ['target_kind', 'target_id']],
    ['notebook_links_target_note', ['target_note_id']],
  ] as const) {
    await db.schema
      .createIndex(name)
      .on('notebook_links')
      .columns([...columns])
      .execute();
  }

  await db.schema
    .createTable('notebook_note_events')
    .addColumn('event_id', 'text', (column) => column.primaryKey())
    .addColumn('note_id', 'text', (column) => column.notNull())
    .modifyEnd(sql`strict`)
    .execute();

  await db.schema
    .createTable('notebook_copies')
    .addColumn('event_id', 'text', (column) => column.notNull())
    .addColumn('note_id', 'text', (column) => column.notNull())
    .addColumn('copied_from', 'text', (column) => column.notNull())
    .addPrimaryKeyConstraint('notebook_copies_key', ['event_id', 'copied_from'])
    .modifyEnd(sql`strict`)
    .execute();

  await db.schema
    .createIndex('notebook_copies_note')
    .on('notebook_copies')
    .column('note_id')
    .execute();

  await db.schema
    .createIndex('notebook_copies_source')
    .on('notebook_copies')
    .column('copied_from')
    .execute();
}

// The versions tables hold what the old rows held, and the projection fills the new ones from the
// log.
async function createNoteRows(db: Kysely<unknown>): Promise<void> {
  for (const table of [
    'notebook_version_privacy',
    'notebook_note_events',
    'notebook_copies',
    'notebook_links',
    'notebook_notes',
  ]) {
    await db.schema.dropTable(table).execute();
  }

  await db.schema
    .createTable('notebook_notes')
    .addColumn('note_id', 'text', (column) => column.primaryKey())
    .addColumn('edited_at_ms', 'integer', (column) => column.notNull())
    .addColumn('is_private', 'integer', (column) =>
      column.notNull().check(sql`is_private in (0, 1)`),
    )
    .addColumn('retire_at_ms', 'integer')
    .addColumn('opened_at_ms', 'integer')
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
