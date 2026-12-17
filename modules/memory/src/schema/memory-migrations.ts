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
        .addPrimaryKeyConstraint('memory_facts_key', ['item_id', 'version'])
        .execute();

      await db.schema
        .createIndex('memory_facts_until')
        .on('memory_facts')
        .column('until_ms')
        .execute();

      await db.schema
        .createTable('memory_notices')
        .addColumn('change_id', 'text', (column) => column.primaryKey())
        .addColumn('item_id', 'text', (column) => column.notNull())
        .addColumn('seq', 'integer', (column) => column.notNull())
        .execute();

      await db.schema
        .createIndex('memory_notices_seq')
        .on('memory_notices')
        .column('seq')
        .execute();
    },
  },
];
