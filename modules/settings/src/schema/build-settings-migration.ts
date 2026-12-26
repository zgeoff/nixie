import type { Migration } from '@heynixie/kernel';
import type { TableNames } from '../types.ts';

// One revision per settings type, named for the type, so two settings types in one feature never
// clash. The values table names the event that set each key, and the audit table holds one line per
// change. Neither holds a value: values stay sealed in the events.
export function buildSettingsMigration(type: string, names: TableNames): Migration {
  return {
    name: `create-${type}-settings`,
    up: async (db) => {
      await db.schema
        .createTable(names.values)
        .addColumn('key', 'text', (column) => column.primaryKey())
        .addColumn('seq', 'integer', (column) => column.notNull())
        .addColumn('event_id', 'text', (column) => column.notNull())
        .execute();

      await db.schema
        .createTable(names.audit)
        .addColumn('event_id', 'text', (column) => column.primaryKey())
        .addColumn('subject_id', 'text', (column) => column.notNull())
        .addColumn('version', 'integer', (column) => column.notNull().unique())
        .addColumn('keys_json', 'text', (column) => column.notNull())
        .addColumn('at_ms', 'integer', (column) => column.notNull())
        .addColumn('actor_id', 'text', (column) => column.notNull())
        .execute();
    },
  };
}
