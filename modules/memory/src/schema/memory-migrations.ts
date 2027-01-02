import type { Migration } from '@heynixie/kernel';
import { sql } from 'kysely';

// Memory's own tables beside the versions helpers' four. They hold IDs, versions, times and the
// clear facts only: text, labels and sources stay in the sealed versions.
export const MEMORY_MIGRATIONS: readonly Migration[] = [
  {
    name: 'create-facts',
    up: async (db) => {
      await db.schema
        .createTable('memory_facts')
        .addColumn('item_id', 'text', (column) => column.notNull())
        .addColumn('version', 'integer', (column) => column.notNull())
        .addColumn('subject', 'text', (column) =>
          column.notNull().check(sql`subject IN ('owner', 'shared', 'self')`),
        )
        .addColumn('provenance', 'text', (column) =>
          column.notNull().check(sql`provenance IN ('owner', 'untrusted')`),
        )
        .addColumn('until_ms', 'integer')
        .addColumn('words_version', 'integer', (column) => column.notNull())
        .addColumn('is_by_owner', 'integer', (column) => column.notNull())
        .addColumn('thread_id', 'text')
        .addColumn('model', 'text')
        .addColumn('edited_version', 'integer', (column) => column.notNull().defaultTo(0))
        .addColumn('is_approved', 'integer', (column) => column.notNull().defaultTo(0))
        .addPrimaryKeyConstraint('memory_facts_key', ['item_id', 'version'])
        .execute();

      await db.schema
        .createIndex('memory_facts_until')
        .on('memory_facts')
        .column('until_ms')
        .execute();

      await db.schema
        .createTable('memory_changes')
        .addColumn('change_id', 'text', (column) => column.primaryKey())
        .addColumn('item_id', 'text', (column) => column.notNull())
        .addColumn('seq', 'integer', (column) => column.notNull())
        .addColumn('made_by', 'text', (column) =>
          column.notNull().check(sql`made_by IN ('owner', 'assistant', 'end-time')`),
        )
        .addColumn('thread_id', 'text')
        .addColumn('move_id', 'text')
        .addColumn('is_news', 'integer', (column) => column.notNull())
        .execute();

      await db.schema
        .createIndex('memory_changes_seq')
        .on('memory_changes')
        .column('seq')
        .execute();

      await db.schema
        .createIndex('memory_changes_move')
        .on('memory_changes')
        .column('move_id')
        .execute();

      await db.schema
        .createTable('memory_usage')
        .addColumn('item_id', 'text', (column) => column.primaryKey())
        .addColumn('searches', 'integer', (column) => column.notNull())
        .addColumn('triggers', 'integer', (column) => column.notNull())
        .addColumn('related', 'integer', (column) => column.notNull())
        .addColumn('named', 'integer', (column) => column.notNull())
        .addColumn('first_at_ms', 'integer', (column) => column.notNull())
        .addColumn('last_at_ms', 'integer')
        .execute();

      await db.schema
        .createTable('memory_held')
        .addColumn('thread_id', 'text', (column) => column.notNull())
        .addColumn('item_id', 'text', (column) => column.notNull())
        .addColumn('words_version', 'integer', (column) => column.notNull())
        .addColumn('seq', 'integer', (column) => column.notNull())
        .addPrimaryKeyConstraint('memory_held_key', ['thread_id', 'item_id'])
        .execute();

      await db.schema.createIndex('memory_held_item').on('memory_held').column('item_id').execute();

      await db.schema
        .createTable('memory_scores')
        .addColumn('seq', 'integer', (column) => column.primaryKey())
        .addColumn('thread_id', 'text', (column) => column.notNull())
        .addColumn('item_id', 'text', (column) => column.notNull())
        .addColumn('words_version', 'integer', (column) => column.notNull())
        .addColumn('at_ms', 'integer', (column) => column.notNull())
        .addColumn('score', 'real')
        .execute();

      await db.schema
        .createIndex('memory_scores_item')
        .on('memory_scores')
        .columns(['item_id', 'thread_id'])
        .execute();
    },
  },
  {
    name: 'link-changes-to-actions',
    up: (db) => db.schema.alterTable('memory_changes').addColumn('action_id', 'text').execute(),
  },
];
