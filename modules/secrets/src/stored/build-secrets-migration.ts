import type { Migration } from '@heynixie/kernel';
import type { SecretTableNames } from './types.ts';

// One revision per secret type. Neither table holds a value or a label: both stay sealed in the
// event.
export function buildSecretsMigration(type: string, names: SecretTableNames): Migration {
  return {
    name: `create-${type}-secrets`,
    up: async (db) => {
      await db.schema
        .createTable(names.current)
        .addColumn('ref', 'text', (column) => column.primaryKey())
        .addColumn('subject_id', 'text', (column) => column.notNull())
        .addColumn('version', 'integer', (column) => column.notNull())
        .addColumn('event_id', 'text', (column) => column.notNull())
        .addColumn('seq', 'integer', (column) => column.notNull())
        .addColumn('is_unsure', 'integer', (column) => column.notNull())
        .addColumn('is_ended', 'integer', (column) => column.notNull())
        .addColumn('renewed_at_ms', 'integer', (column) => column.notNull())
        .addColumn('key_id', 'text')
        .execute();

      await db.schema
        .createTable(names.audit)
        .addColumn('event_id', 'text', (column) => column.primaryKey())
        .addColumn('ref', 'text', (column) => column.notNull())
        .addColumn('subject_id', 'text', (column) => column.notNull())
        .addColumn('version', 'integer', (column) => column.notNull())
        .addColumn('change', 'text', (column) => column.notNull())
        .addColumn('at_ms', 'integer', (column) => column.notNull())
        .addColumn('actor_id', 'text', (column) => column.notNull())
        .execute();

      await db.schema
        .createIndex(`${names.audit}_ref`)
        .on(names.audit)
        .columns(['ref', 'version'])
        .execute();
    },
  };
}
