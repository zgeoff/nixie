import type { Migration } from '@heynixie/kernel';
import type { TableNames } from '../types.ts';

// One revision per item type, named for the type, so two types in one feature never clash. The
// tables hold no body, text or hash. A version row keeps its event's references and the feature's
// clear fields, which hold only IDs and states, so an undo can carry them back.
export function buildVersionsSchema(type: string, names: TableNames): Migration {
  return {
    name: `create-${type}-versions`,
    up: async (db) => {
      await db.schema
        .createTable(names.items)
        .addColumn('item_id', 'text', (column) => column.primaryKey())
        .addColumn('short_id', 'text', (column) => column.notNull())
        .addColumn('version', 'integer', (column) => column.notNull())
        .addColumn('first_version', 'integer', (column) => column.notNull())
        .addColumn('event_id', 'text', (column) => column.notNull())
        .addColumn('is_retired', 'integer', (column) => column.notNull())
        .addColumn('is_forgotten', 'integer', (column) => column.notNull())
        .addColumn('created_at_ms', 'integer', (column) => column.notNull())
        .addColumn('changed_at_ms', 'integer', (column) => column.notNull())
        .execute();

      await db.schema
        .createIndex(`${names.items}_listing`)
        .on(names.items)
        .columns(['is_forgotten', 'is_retired', 'changed_at_ms', 'item_id'])
        .execute();

      await db.schema
        .createTable(names.versions)
        .addColumn('item_id', 'text', (column) => column.notNull())
        .addColumn('version', 'integer', (column) => column.notNull())
        .addColumn('event_id', 'text', (column) => column.notNull().unique())
        .addColumn('at_ms', 'integer', (column) => column.notNull())
        .addColumn('actor_id', 'text', (column) => column.notNull())
        .addColumn('is_erased', 'integer', (column) => column.notNull())
        .addColumn('references_json', 'text', (column) => column.notNull())
        .addColumn('clear_json', 'text', (column) => column.notNull())
        .addPrimaryKeyConstraint(`${names.versions}_key`, ['item_id', 'version'])
        .execute();

      await db.schema
        .createTable(names.changes)
        .addColumn('change_id', 'text', (column) => column.primaryKey())
        .addColumn('item_id', 'text', (column) => column.notNull())
        .addColumn('seq', 'integer', (column) => column.notNull())
        .addColumn('kind', 'text', (column) => column.notNull())
        .addColumn('version', 'integer', (column) => column.notNull())
        .addColumn('flag', 'text')
        .addColumn('is_on', 'integer')
        .addColumn('undoes', 'text')
        .addColumn('at_ms', 'integer', (column) => column.notNull())
        .addColumn('actor_id', 'text', (column) => column.notNull())
        .execute();

      await db.schema
        .createIndex(`${names.changes}_item`)
        .on(names.changes)
        .columns(['item_id', 'seq'])
        .execute();

      await db.schema
        .createIndex(`${names.changes}_undoes`)
        .on(names.changes)
        .column('undoes')
        .execute();

      await db.schema
        .createTable(names.flags)
        .addColumn('item_id', 'text', (column) => column.notNull())
        .addColumn('flag', 'text', (column) => column.notNull())
        .addPrimaryKeyConstraint(`${names.flags}_key`, ['item_id', 'flag'])
        .execute();

      await db.schema
        .createIndex(`${names.flags}_flag`)
        .on(names.flags)
        .columns(['flag', 'item_id'])
        .execute();
    },
  };
}
