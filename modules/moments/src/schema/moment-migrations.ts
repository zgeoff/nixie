import type { Migration } from '@heynixie/kernel';

// The tables beside the versions helpers' four. They hold IDs, places, times and tool names alone.
export const MOMENT_MIGRATIONS: readonly Migration[] = [
  {
    name: 'create-stretches',
    up: async (db) => {
      await db.schema
        .createTable('moments_stretches')
        .addColumn('moment_id', 'text', (column) => column.primaryKey())
        .addColumn('thread_id', 'text', (column) => column.notNull())
        .addColumn('first_seq', 'integer', (column) => column.notNull())
        .addColumn('last_seq', 'integer', (column) => column.notNull())
        .addColumn('kept_at_ms', 'integer', (column) => column.notNull())
        .addColumn('kept_seq', 'integer', (column) => column.notNull())
        .addColumn('edited_at_ms', 'integer')
        .addColumn('reflection_count', 'integer', (column) => column.notNull())
        .execute();

      await db.schema
        .createIndex('moments_stretches_kept')
        .on('moments_stretches')
        .column('kept_seq')
        .execute();

      await db.schema
        .createIndex('moments_stretches_thread')
        .on('moments_stretches')
        .columns(['thread_id', 'first_seq'])
        .execute();

      await db.schema
        .createTable('moments_tool_uses')
        .addColumn('event_id', 'text', (column) => column.primaryKey())
        .addColumn('moment_id', 'text', (column) => column.notNull())
        .addColumn('seq', 'integer', (column) => column.notNull())
        .addColumn('position', 'integer', (column) => column.notNull())
        .addColumn('at_ms', 'integer', (column) => column.notNull())
        .addColumn('action_id', 'text')
        .addColumn('name', 'text', (column) => column.notNull())
        .addColumn('outcome', 'text')
        .addUniqueConstraint('moments_tool_uses_place', ['moment_id', 'seq', 'position'])
        .execute();

      await db.schema
        .createIndex('moments_tool_uses_action')
        .on('moments_tool_uses')
        .column('action_id')
        .execute();

      await db.schema
        .createTable('moments_links')
        .addColumn('event_id', 'text', (column) => column.primaryKey())
        .addColumn('moment_id', 'text', (column) => column.notNull())
        .addColumn('item_type', 'text', (column) => column.notNull())
        .addColumn('item_id', 'text', (column) => column.notNull())
        .addUniqueConstraint('moments_links_item', ['moment_id', 'item_type', 'item_id'])
        .execute();
    },
  },
  {
    name: 'keep-tool-use-ids',
    up: async (db) => {
      await db.schema.alterTable('moments_tool_uses').addColumn('subject_id', 'text').execute();
    },
  },
  {
    name: 'drop-reverse-stretch-lookups',
    up: async (db) => {
      await db.schema.dropIndex('moments_tool_uses_action').execute();
      await db.schema.dropIndex('moments_stretches_thread').execute();
      await db.schema.alterTable('moments_stretches').dropColumn('first_seq').execute();
      await db.schema.alterTable('moments_stretches').dropColumn('last_seq').execute();

      await db.schema
        .createIndex('moments_stretches_by_thread')
        .on('moments_stretches')
        .column('thread_id')
        .execute();
    },
  },
];
